'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const { healthFindings } = require('../build/lib/health');

const LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

/** A scene object as the GUI stores it */
function scene(id, native, common) {
    return {
        _id: id,
        type: 'state',
        common: {
            name: id.split('.').pop(),
            type: 'mixed',
            role: 'scene.state',
            enabled: true,
            engine: 'system.adapter.scenes.0',
            ...common,
        },
        native: {
            onTrue: { trigger: {}, cron: null, astro: null },
            onFalse: { enabled: false, trigger: {}, cron: null, astro: null },
            easy: true,
            members: [],
            ...native,
        },
    };
}

function member(id, extra) {
    return { id, setIfTrue: true, setIfFalse: null, delay: 0, disabled: false, desc: null, ...extra };
}

function enumMember(enums) {
    return {
        enums: { rooms: [], funcs: [], others: [], exclude: [], type: 'boolean', delay: 0, ...enums },
        setIfTrue: true,
        setIfFalse: null,
    };
}

/** The data of the adapter, which runs in its own context */
const plain = value => JSON.parse(JSON.stringify(value));

const tick = () => new Promise(resolve => setTimeout(resolve, 10));

/**
 * The built adapter with a fake controller: the objects are in memory, states are empty, writes of states are ignored
 *
 * @param {Record<string, object>} objects the objects by ID
 */
function createAdapter(objects) {
    const filename = require.resolve('../build/main.js');
    const load = createRequire(filename);
    const adapterModule = { exports: {} };
    vm.runInNewContext(
        fs.readFileSync(filename, 'utf8'),
        {
            module: adapterModule,
            exports: adapterModule.exports,
            __filename: filename,
            __dirname: path.dirname(filename),
            setTimeout,
            clearTimeout,
            require: id =>
                id === '@iobroker/adapter-core'
                    ? {
                          Adapter: class {
                              constructor(options) {
                                  this.handlers = options;
                              }
                          },
                      }
                    : load(id),
        },
        { filename },
    );
    const adapter = adapterModule.exports();
    adapter.namespace = 'scenes.0';
    adapter.log = { debug() {}, info() {}, warn() {}, error() {} };
    const clone = obj => JSON.parse(JSON.stringify(obj));
    adapter.getForeignObjectsAsync = async () => {
        const result = {};
        Object.keys(objects)
            .filter(id => id.startsWith('scene.'))
            .forEach(id => (result[id] = clone(objects[id])));
        return result;
    };
    adapter.getForeignObjectAsync = async id => (objects[id] ? clone(objects[id]) : null);
    adapter.objectWrites = [];
    adapter.setForeignObjectAsync = async (id, obj) => {
        adapter.objectWrites.push(id);
        objects[id] = clone(obj);
    };
    adapter.getObjectViewAsync = async (_design, type) => ({
        rows: Object.keys(objects)
            .filter(id => objects[id].type === type)
            .map(id => ({ id, value: clone(objects[id]) })),
    });
    adapter.getForeignState = (id, cb) => cb(null, null);
    adapter.setForeignState = () => {};
    adapter.setForeignStateAsync = async () => {};
    adapter.subscribeForeignStatesAsync = async () => {};
    adapter.unsubscribeForeignStates = () => {};
    adapter.restarts = 0;
    adapter.restartAdapter = () => adapter.restarts++;
    adapter.sent = [];
    adapter.sendTo = (to, command, message, callback) => adapter.sent.push({ to, command, message, callback });
    return adapter;
}

async function start(adapter) {
    adapter.loading = adapter.main();
    await adapter.loading;
}

/** Stops the jobs of node-schedule */
function stop(adapter) {
    Object.values(adapter.cronTasks).forEach(job => job?.cancel());
}

describe('Findings for the system health of admin', function () {
    describe('healthFindings', function () {
        it('reports nothing while all is well', function () {
            const scenes = [
                scene('scene.0.ok', {
                    onTrue: { trigger: { id: 'a.0.t', condition: '>=' }, cron: '0 7 * * *' },
                    members: [member('a.0.x')],
                }),
                // disabled by the user, not by the loop protection
                scene('scene.0.off', { members: [member('a.0.x')] }, { enabled: false }),
            ];
            assert.deepEqual(healthFindings({ scenes, running: ['scene.0.ok'] }), []);
            assert.deepEqual(healthFindings({ scenes: [], running: [] }), []);
        });

        it('reports a scene that the loop protection switched off, while it is disabled', function () {
            const ts = Date.UTC(2026, 11, 3, 12, 0, 0);
            const loop = scene(
                'scene.0.Bath.loop#1',
                { members: [member('a.0.x')], disabledByLoop: { ts, count: 101, interval: 10000 } },
                { enabled: false },
            );
            const [finding, ...rest] = healthFindings({ scenes: [loop], running: [] });
            assert.deepEqual(rest, []);
            assert.equal(finding.check, 'sceneDisabledByLoop');
            assert.equal(finding.severity, 'warning');
            assert.equal(finding.lens, 'config');
            assert.equal(finding.subject, 'scene.0.Bath.loop#1');
            assert.equal(finding.link, '#tab-scenes/scene.0.Bath.loop%231');
            assert.equal(
                finding.message.en,
                `The scene was activated 101 times in 10 s and switched off on ${new Date(ts).toLocaleDateString('en')}. It probably writes a state that triggers it again: correct this and enable the scene`,
            );
            assert.ok(
                finding.message.de.includes(
                    `101-mal in 10 s aktiviert und am ${new Date(ts).toLocaleDateString('de')}`,
                ),
            );

            // enabled again: the marker does not count
            loop.common.enabled = true;
            assert.deepEqual(healthFindings({ scenes: [loop], running: [loop._id] }), []);
        });

        it('reports the schedules that cannot run, only of the scenes that run', function () {
            const scenes = [
                scene('scene.0.s', { members: [member('a.0.x')] }),
                scene('scene.0.g', { onFalse: { enabled: true, trigger: {} }, members: [member('a.0.x')] }),
                scene('scene.0.off', { members: [member('a.0.x')] }, { enabled: false }),
            ];
            const findings = healthFindings({
                scenes,
                running: ['scene.0.s', 'scene.0.g'],
                invalidCrons: {
                    'scene.0.s': [{ isTrue: true, cron: '61 * * * *' }],
                    'scene.0.g': [
                        { isTrue: true, cron: 'abc' },
                        { isTrue: false, cron: '0 0 30 2 *' },
                    ],
                    'scene.0.off': [{ isTrue: true, cron: 'abc' }],
                },
            });
            assert.deepEqual(
                findings.map(f => [f.check, f.severity, f.subject]),
                [
                    ['invalidCron', 'error', 'scene.0.s'],
                    ['invalidCron', 'error', 'scene.0.g'],
                ],
            );
            assert.equal(
                findings[0].message.en,
                'The schedule "61 * * * *" is invalid or never due: the scene is not activated by time',
            );
            assert.ok(findings[1].message.en.startsWith('The schedule "abc" (TRUE), "0 0 30 2 *" (FALSE) is invalid'));
        });

        it('reports the trigger conditions that the adapter does not know', function () {
            const scenes = [
                scene('scene.0.bad', {
                    onTrue: { trigger: { id: 'a.0.t', condition: '=~' } },
                    members: [member('a.0.x')],
                }),
                scene('scene.0.group', {
                    onTrue: { trigger: { id: 'a.0.t', condition: 'update' } },
                    onFalse: { enabled: true, trigger: { id: 'a.0.f', condition: null } },
                    members: [member('a.0.x')],
                }),
                // without a condition the adapter compares with ==
                scene('scene.0.default', { onTrue: { trigger: { id: 'a.0.t' } }, members: [member('a.0.x')] }),
                // the trigger of FALSE of a scene without FALSE and a trigger without ID do not run
                scene('scene.0.unused', {
                    onTrue: { trigger: { condition: '~' } },
                    onFalse: { enabled: false, trigger: { id: 'a.0.f', condition: '~' } },
                    members: [member('a.0.x')],
                }),
                scene(
                    'scene.0.disabled',
                    { onTrue: { trigger: { id: 'a.0.t', condition: '~' } }, members: [member('a.0.x')] },
                    { enabled: false },
                ),
            ];
            const findings = healthFindings({
                scenes,
                running: ['scene.0.bad', 'scene.0.group', 'scene.0.default', 'scene.0.unused'],
            });
            assert.deepEqual(
                findings.map(f => [f.check, f.severity, f.subject, f.message.en]),
                [
                    [
                        'unsupportedCondition',
                        'error',
                        'scene.0.bad',
                        'The trigger uses the condition "=~", which the adapter does not know: the trigger never activates the scene',
                    ],
                    [
                        'unsupportedCondition',
                        'error',
                        'scene.0.group',
                        'The trigger uses the condition "null" (FALSE), which the adapter does not know: the trigger never activates the scene',
                    ],
                ],
            );
        });

        it('reports the members from rooms and functions without states, one finding per scene', function () {
            const scenes = [scene('scene.0.one', {}), scene('scene.0.many', {})];
            const findings = healthFindings({
                scenes,
                running: ['scene.0.one', 'scene.0.many'],
                emptyEnumMembers: { 'scene.0.one': [1], 'scene.0.many': [4, 0, 4] },
            });
            assert.deepEqual(
                findings.map(f => [f.check, f.severity, f.subject, f.message.en, f.message.de]),
                [
                    [
                        'enumMemberEmpty',
                        'warning',
                        'scene.0.one',
                        'Member 2 takes its states from rooms and functions, but finds none to switch: it does nothing',
                        'Mitglied 2 nimmt seine Datenpunkte aus Räumen und Funktionen, findet aber keine zum Schalten: es bewirkt nichts',
                    ],
                    [
                        'enumMemberEmpty',
                        'warning',
                        'scene.0.many',
                        'Members 1, 5 take their states from rooms and functions, but find none to switch: they do nothing',
                        'Die Mitglieder 1, 5 nehmen ihre Datenpunkte aus Räumen und Funktionen, finden aber keine zum Schalten: sie bewirken nichts',
                    ],
                ],
            );
        });

        it('puts the errors first, gives at most 20 findings and every text in every language', function () {
            const scenes = [];
            const running = [];
            const invalidCrons = {};
            const emptyEnumMembers = {};
            for (let i = 0; i < 15; i++) {
                const id = `scene.0.s${i}`;
                scenes.push(
                    scene(id, {
                        onTrue: { trigger: { id: 'a.0.t', condition: '~' } },
                        members: [member('a.0.x')],
                    }),
                );
                running.push(id);
                emptyEnumMembers[id] = [0];
                invalidCrons[id] = [{ isTrue: true, cron: 'abc' }];
            }
            scenes.push(
                scene(
                    'scene.0.loop',
                    { members: [member('a.0.x')], disabledByLoop: { ts: Date.now(), count: 3, interval: 1500 } },
                    { enabled: false },
                ),
            );
            const findings = healthFindings({ scenes, running, invalidCrons, emptyEnumMembers });
            assert.equal(findings.length, 20);
            assert.ok(findings.every(f => f.severity === 'error'));

            // one of each kind
            const kinds = healthFindings({
                scenes: [scenes[0], scenes.at(-1)],
                running: [scenes[0]._id],
                invalidCrons,
                emptyEnumMembers,
            });
            assert.deepEqual(
                kinds.map(f => [f.check, f.severity]),
                [
                    ['invalidCron', 'error'],
                    ['unsupportedCondition', 'error'],
                    ['enumMemberEmpty', 'warning'],
                    ['sceneDisabledByLoop', 'warning'],
                ],
            );
            assert.ok(kinds[3].message.en.includes('3 times in 1.5 s'));
            for (const finding of kinds) {
                assert.match(finding.check, /^[A-Za-z0-9_-]{1,64}$/);
                for (const texts of [finding.title, finding.message]) {
                    assert.deepEqual(Object.keys(texts), LANGUAGES);
                    for (const lang of LANGUAGES) {
                        assert.ok(texts[lang] && !/\{\w+}/.test(texts[lang]), `${finding.check} ${lang}`);
                        assert.ok(
                            texts[lang].length <= (texts === finding.title ? 120 : 500),
                            `${finding.check} ${lang}`,
                        );
                    }
                }
                // translated, not English
                assert.notEqual(finding.title.de, finding.title.en);
                assert.notEqual(finding.message.de, finding.message.en);
            }
        });
    });

    describe('the adapter', function () {
        const state = id => ({ _id: id, type: 'state', common: { type: 'boolean', write: true }, native: {} });
        let objects;
        let adapter;

        beforeEach(function () {
            objects = {
                'a.0.x': state('a.0.x'),
                'a.0.l1': state('a.0.l1'),
                'enum.rooms.kitchen': {
                    _id: 'enum.rooms.kitchen',
                    type: 'enum',
                    common: { name: 'Kitchen', members: ['a.0.l1'] },
                    native: {},
                },
                'enum.rooms.empty': {
                    _id: 'enum.rooms.empty',
                    type: 'enum',
                    common: { name: 'Empty', members: [] },
                    native: {},
                },
                'enum.functions.light': {
                    _id: 'enum.functions.light',
                    type: 'enum',
                    common: { name: 'Light', members: ['a.0.other'] },
                    native: {},
                },
            };
        });

        afterEach(function () {
            adapter && stop(adapter);
        });

        it('answers getHealth with the schedules, the conditions and the empty members it found', async function () {
            objects['scene.0.cron'] = scene('scene.0.cron', {
                onTrue: { trigger: {}, cron: '61 * * * *' },
                members: [member('a.0.x')],
            });
            objects['scene.0.ok'] = scene('scene.0.ok', {
                onTrue: { trigger: {}, cron: '0 7 * * *' },
                members: [member('a.0.x')],
            });
            objects['scene.0.condition'] = scene('scene.0.condition', {
                onTrue: { trigger: { id: 'a.0.x', condition: '~' } },
                members: [member('a.0.x')],
            });
            objects['scene.0.rooms'] = scene('scene.0.rooms', {
                members: [
                    member('a.0.x'),
                    // finds a.0.l1
                    enumMember({ rooms: ['enum.rooms.kitchen'] }),
                    // empty room
                    enumMember({ rooms: ['enum.rooms.empty'] }),
                    // nothing in the kitchen is a light
                    enumMember({ rooms: ['enum.rooms.kitchen'], funcs: ['enum.functions.light'] }),
                    // a deleted room: admin reports it, the adapter must not fail
                    enumMember({ rooms: ['enum.rooms.deleted'] }),
                    member('a.0.x', { disabled: true }),
                ],
            });
            adapter = createAdapter(objects);
            await start(adapter);

            await adapter.onMessage({
                command: 'getHealth',
                from: 'system.adapter.admin.0',
                callback: { id: 1 },
                message: { lang: 'de' },
            });
            assert.equal(adapter.sent.length, 1);
            const { to, command, message, callback } = adapter.sent[0];
            assert.equal(to, 'system.adapter.admin.0');
            assert.equal(command, 'getHealth');
            assert.deepEqual(plain(callback), { id: 1 });
            assert.deepEqual(
                plain(message).map(f => [f.check, f.subject, f.message.en]),
                [
                    [
                        'invalidCron',
                        'scene.0.cron',
                        'The schedule "61 * * * *" is invalid or never due: the scene is not activated by time',
                    ],
                    [
                        'unsupportedCondition',
                        'scene.0.condition',
                        'The trigger uses the condition "~", which the adapter does not know: the trigger never activates the scene',
                    ],
                    [
                        'enumMemberEmpty',
                        'scene.0.rooms',
                        'Members 3, 4 take their states from rooms and functions, but find none to switch: they do nothing',
                    ],
                ],
            );
            // the valid rule runs
            assert.ok(adapter.cronTasks['scene.0.ok_true']);
            assert.equal(adapter.cronTasks['scene.0.cron_true'], null);
        });

        it('answers before the start with nothing', async function () {
            const fresh = createAdapter(objects);
            assert.deepEqual(plain(await fresh.getHealth()), []);
        });

        it('stores why the loop protection switched a scene off and forgets it when the scene is enabled', async function () {
            objects['scene.0.loop'] = scene('scene.0.loop', {
                members: [member('a.0.x')],
                loopProtectionCount: 2,
                loopProtectionInterval: 5000,
            });
            adapter = createAdapter(objects);
            await start(adapter);
            for (let i = 0; i < 3; i++) {
                adapter.activateScene('scene.0.loop', true);
            }
            await tick();
            assert.equal(objects['scene.0.loop'].common.enabled, false);
            const marker = objects['scene.0.loop'].native.disabledByLoop;
            assert.equal(marker.count, 3);
            assert.equal(marker.interval, 5000);
            assert.equal(typeof marker.ts, 'number');

            // the reason survives a restart of the adapter
            adapter = createAdapter(objects);
            await start(adapter);
            const findings = plain(await adapter.getHealth());
            assert.deepEqual(
                findings.map(f => [f.check, f.subject]),
                [['sceneDisabledByLoop', 'scene.0.loop']],
            );
            assert.ok(findings[0].message.en.startsWith('The scene was activated 3 times in 5 s'));

            // enabled by the message
            await adapter.onMessage({ command: 'enable', from: 'x', message: 'scene.0.loop', callback: { id: 2 } });
            assert.equal(objects['scene.0.loop'].common.enabled, true);
            assert.equal(objects['scene.0.loop'].native.disabledByLoop, undefined);
        });

        it('forgets the loop when the scene is enabled elsewhere, e.g. in the GUI', async function () {
            objects['scene.0.loop'] = scene(
                'scene.0.loop',
                { members: [member('a.0.x')], disabledByLoop: { ts: 1, count: 101, interval: 10000 } },
                { enabled: false },
            );
            adapter = createAdapter(objects);
            await start(adapter);
            assert.equal(plain(await adapter.getHealth())[0].check, 'sceneDisabledByLoop');

            // a disabled scene that is changed keeps the reason
            adapter.onObjectChange('scene.0.loop', objects['scene.0.loop']);
            await tick();
            assert.deepEqual(adapter.objectWrites, []);
            assert.equal(adapter.restarts, 1);

            // enabled: the adapter writes the object without the reason, its change restarts the scenes
            objects['scene.0.loop'].common.enabled = true;
            adapter.onObjectChange('scene.0.loop', plain(objects['scene.0.loop']));
            await tick();
            assert.deepEqual(adapter.objectWrites, ['scene.0.loop']);
            assert.equal(objects['scene.0.loop'].native.disabledByLoop, undefined);
            assert.equal(objects['scene.0.loop'].common.enabled, true);
            assert.equal(adapter.restarts, 1);
        });

        it('forgets the loop of a scene that was enabled while the adapter did not run', async function () {
            objects['scene.0.loop'] = scene('scene.0.loop', {
                members: [member('a.0.x')],
                disabledByLoop: { ts: 1, count: 101, interval: 10000 },
            });
            objects['scene.0.still'] = scene(
                'scene.0.still',
                { members: [member('a.0.x')], disabledByLoop: { ts: 1, count: 101, interval: 10000 } },
                { enabled: false },
            );
            adapter = createAdapter(objects);
            await start(adapter);
            await adapter.forgetLoopsOfEnabledScenes();
            assert.deepEqual(adapter.objectWrites, ['scene.0.loop']);
            assert.equal(objects['scene.0.loop'].native.disabledByLoop, undefined);
            assert.ok(objects['scene.0.still'].native.disabledByLoop);
            assert.deepEqual(
                plain(await adapter.getHealth()).map(f => f.subject),
                ['scene.0.still'],
            );
        });
    });
});
