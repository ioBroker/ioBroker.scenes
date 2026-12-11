'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const { collectSceneUsages, filterStateUsages } = require('../build/lib/stateUsages');

/**
 * The built adapter with a fake controller: the objects are in memory, states are empty, writes are ignored
 *
 * @param {Record<string, object>} objects the objects by ID
 */
function createAdapter(objects) {
    const filename = require.resolve('../build/main.js');
    const load = createRequire(filename);
    const adapterModule = { exports: {} };
    // Replace only the controller connection; execute the actual built adapter.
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
    adapter.getObjectViewAsync = async (_design, type) => ({
        rows: Object.keys(objects)
            .filter(id => objects[id].type === type)
            .map(id => ({ id, value: clone(objects[id]) })),
    });
    adapter.getForeignState = (id, cb) => cb(null, null);
    adapter.setForeignStateAsync = async () => {};
    adapter.subscribeForeignStatesAsync = async () => {};
    adapter.unsubscribeForeignStates = () => {};
    adapter.sent = [];
    adapter.sendTo = (to, command, message, callback) => adapter.sent.push({ to, command, message, callback });
    return adapter;
}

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

/** The usages without the fields, that are the same for all usages of a scene */
function short(usages) {
    return usages.map(({ objectId, link, ...rest }) => rest);
}

describe('getStateUsages', function () {
    describe('collectSceneUsages', function () {
        it('reports the members of a scene as written and read', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.Evening', {
                        members: [member('hm-rpc.0.A.STATE'), member('hm-rpc.0.B.LEVEL', { setIfTrue: 40 })],
                    }),
                ],
                lang: 'en',
            });
            assert.deepEqual(usages, [
                {
                    id: 'hm-rpc.0.A.STATE',
                    access: ['write', 'read'],
                    where: ['Scene "Evening"', 'Member 1'],
                    objectId: 'scene.0.Evening',
                    link: '#tab-scenes/scene.0.Evening',
                },
                {
                    id: 'hm-rpc.0.B.LEVEL',
                    access: ['write', 'read'],
                    where: ['Scene "Evening"', 'Member 2'],
                    objectId: 'scene.0.Evening',
                    link: '#tab-scenes/scene.0.Evening',
                },
            ]);
        });

        it('puts the folders before the scene, the description after the member and encodes the link', function () {
            const [usage] = collectSceneUsages({
                scenes: [
                    scene(
                        'scene.0.Bath.Lights.all#on',
                        { members: [member('hm-rpc.0.A.STATE', { desc: 'Ceiling' })] },
                        { name: { en: 'All lights', de: 'Alle Lichter' } },
                    ),
                ],
                lang: 'de',
            });
            assert.deepEqual(usage.where, ['Bath', 'Lights', 'Szene "Alle Lichter"', 'Mitglied 1 (Ceiling)']);
            assert.equal(usage.link, '#tab-scenes/scene.0.Bath.Lights.all%23on');
            assert.equal(usage.objectId, 'scene.0.Bath.Lights.all#on');
        });

        it('reports the triggers of a scene and of a group, but not cron', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.door', {
                        onTrue: {
                            trigger: { id: 'hm-rpc.0.DOOR.STATE', condition: '==', value: 'true' },
                            cron: '0 7 * * *',
                        },
                        members: [member('hm-rpc.0.A.STATE')],
                    }),
                    scene('scene.0.group', {
                        onTrue: { trigger: { id: 'hm-rpc.0.ON.PRESS' } },
                        onFalse: { enabled: true, trigger: { id: 'hm-rpc.0.OFF.PRESS' } },
                        members: [member('hm-rpc.0.B.STATE', { setIfFalse: false })],
                    }),
                ],
                lang: 'en',
            });
            assert.deepEqual(short(usages), [
                { id: 'hm-rpc.0.A.STATE', access: ['write', 'read'], where: ['Scene "door"', 'Member 1'] },
                { id: 'hm-rpc.0.DOOR.STATE', access: ['trigger'], where: ['Scene "door"', 'Trigger'] },
                { id: 'hm-rpc.0.B.STATE', access: ['write', 'read'], where: ['Group "group"', 'Member 1'] },
                { id: 'hm-rpc.0.ON.PRESS', access: ['trigger'], where: ['Group "group"', 'Trigger for TRUE'] },
                { id: 'hm-rpc.0.OFF.PRESS', access: ['trigger'], where: ['Group "group"', 'Trigger for FALSE'] },
            ]);
        });

        it('ignores the trigger for FALSE of a scene without FALSE, like the adapter', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.s', {
                        onFalse: { enabled: false, trigger: { id: 'hm-rpc.0.OFF.PRESS' } },
                        members: [member('hm-rpc.0.A.STATE')],
                    }),
                ],
            });
            assert.deepEqual(
                usages.map(u => u.id),
                ['hm-rpc.0.A.STATE'],
            );
        });

        it('reads the states of the setpoints "{{id}}"', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.s', {
                        members: [member('hm-rpc.0.A.LEVEL', { setIfTrue: '{{0_userdata.0.level}}' })],
                    }),
                    scene('scene.0.g', {
                        onFalse: { enabled: true, trigger: {} },
                        members: [
                            member('hm-rpc.0.B.LEVEL', {
                                setIfTrue: ' {{0_userdata.0.on}} ',
                                setIfFalse: '{{0_userdata.0.off}}',
                            }),
                        ],
                    }),
                ],
                lang: 'en',
            });
            assert.deepEqual(short(usages), [
                { id: 'hm-rpc.0.A.LEVEL', access: ['write', 'read'], where: ['Scene "s"', 'Member 1'] },
                { id: '0_userdata.0.level', access: ['read'], where: ['Scene "s"', 'Member 1', 'Setpoint'] },
                { id: 'hm-rpc.0.B.LEVEL', access: ['write', 'read'], where: ['Group "g"', 'Member 1'] },
                {
                    id: '0_userdata.0.on',
                    access: ['read'],
                    where: ['Group "g"', 'Member 1', 'Setpoint for TRUE'],
                },
                {
                    id: '0_userdata.0.off',
                    access: ['read'],
                    where: ['Group "g"', 'Member 1', 'Setpoint for FALSE'],
                },
            ]);
        });

        it('only reads a member without a value', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.s', {
                        members: [member('hm-rpc.0.A.STATE', { setIfTrue: null, setIfFalse: false })],
                    }),
                ],
            });
            assert.deepEqual(usages[0].access, ['read']);
        });

        it('writes the members of a virtual group with the value of the group', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.blinds', {
                        virtualGroup: true,
                        aggregation: 'avg',
                        members: [member('hm-rpc.0.A.LEVEL', { setIfTrue: '{{0_userdata.0.ignored}}' })],
                    }),
                ],
                lang: 'en',
            });
            assert.deepEqual(short(usages), [
                {
                    id: 'hm-rpc.0.A.LEVEL',
                    access: ['write', 'read'],
                    where: ['Virtual group "blinds"', 'Member 1'],
                },
            ]);
        });

        it('marks the usages of disabled scenes and members as inactive', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene(
                        'scene.0.off',
                        {
                            onTrue: { trigger: { id: 'hm-rpc.0.T.STATE' } },
                            members: [member('hm-rpc.0.A.STATE')],
                        },
                        { enabled: false },
                    ),
                    scene('scene.0.on', {
                        onTrue: { trigger: { id: 'hm-rpc.0.T.STATE' } },
                        members: [member('hm-rpc.0.B.STATE'), member('hm-rpc.0.C.STATE', { disabled: true })],
                    }),
                    // only disabled members: the adapter does not run the scene at all
                    scene('scene.0.empty', {
                        onTrue: { trigger: { id: 'hm-rpc.0.T.STATE' } },
                        members: [member('hm-rpc.0.D.STATE', { disabled: true })],
                    }),
                ],
            });
            assert.deepEqual(
                usages.map(u => [u.objectId, u.id, u.active]),
                [
                    ['scene.0.off', 'hm-rpc.0.A.STATE', false],
                    ['scene.0.off', 'hm-rpc.0.T.STATE', false],
                    ['scene.0.on', 'hm-rpc.0.B.STATE', undefined],
                    ['scene.0.on', 'hm-rpc.0.C.STATE', false],
                    ['scene.0.on', 'hm-rpc.0.T.STATE', undefined],
                    ['scene.0.empty', 'hm-rpc.0.D.STATE', false],
                    ['scene.0.empty', 'hm-rpc.0.T.STATE', false],
                ],
            );
        });

        it('reads the rooms and functions of a member and writes the states taken from them at runtime', function () {
            const usages = collectSceneUsages({
                scenes: [
                    scene('scene.0.kitchen', {
                        members: [
                            member('hm-rpc.0.A.STATE'),
                            {
                                enums: {
                                    rooms: ['enum.rooms.kitchen'],
                                    funcs: ['enum.functions.light'],
                                    others: [],
                                    exclude: [],
                                    type: 'boolean',
                                    delay: 0,
                                },
                                setIfTrue: true,
                                setIfFalse: null,
                            },
                        ],
                    }),
                ],
                resolved: { 'scene.0.kitchen': { 1: ['hm-rpc.0.L1.STATE', 'hm-rpc.0.L2.STATE', 'hm-rpc.0.L1.STATE'] } },
                lang: 'en',
            });
            assert.deepEqual(short(usages), [
                { id: 'hm-rpc.0.A.STATE', access: ['write', 'read'], where: ['Scene "kitchen"', 'Member 1'] },
                { id: 'enum.rooms.kitchen', access: ['read'], where: ['Scene "kitchen"', 'Member 2'] },
                { id: 'enum.functions.light', access: ['read'], where: ['Scene "kitchen"', 'Member 2'] },
                {
                    id: 'hm-rpc.0.L1.STATE',
                    access: ['write', 'read'],
                    where: ['Scene "kitchen"', 'Member 2'],
                    runtime: true,
                },
                {
                    id: 'hm-rpc.0.L2.STATE',
                    access: ['write', 'read'],
                    where: ['Scene "kitchen"', 'Member 2'],
                    runtime: true,
                },
            ]);
        });

        it('translates the fixed words and falls back to English', function () {
            const scenes = [
                scene('scene.0.g', {
                    onTrue: { trigger: { id: 'a.0.on' } },
                    onFalse: { enabled: true, trigger: { id: 'a.0.off' } },
                    members: [member('a.0.x', { setIfTrue: '{{a.0.v}}' })],
                }),
                scene('scene.0.vg', { virtualGroup: true, members: [member('a.0.y')] }),
            ];
            const languages = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
            const texts = new Set();
            for (const lang of languages) {
                const usages = collectSceneUsages({ scenes, lang });
                const words = usages.flatMap(u => u.where).join('|');
                assert.ok(!texts.has(words), `${lang} is not translated`);
                texts.add(words);
                for (const text of usages.flatMap(u => u.where)) {
                    assert.ok(text && !text.includes('%s'), `${lang}: ${text}`);
                }
            }
            assert.deepEqual(
                collectSceneUsages({ scenes, lang: 'de' }).map(u => u.where),
                [
                    ['Gruppe "g"', 'Mitglied 1'],
                    ['Gruppe "g"', 'Mitglied 1', 'Sollwert für TRUE'],
                    ['Gruppe "g"', 'Auslöser für TRUE'],
                    ['Gruppe "g"', 'Auslöser für FALSE'],
                    ['Virtuelle Gruppe "vg"', 'Mitglied 1'],
                ],
            );
            assert.deepEqual(
                collectSceneUsages({ scenes, lang: 'xx' }).map(u => u.where),
                collectSceneUsages({ scenes }).map(u => u.where),
            );
            assert.deepEqual(collectSceneUsages({ scenes }).map(u => u.where)[0], ['Group "g"', 'Member 1']);
        });

        it('takes the name in the language, else English, else the last part of the ID', function () {
            const names = collectSceneUsages({
                scenes: [
                    scene('scene.0.a', { members: [member('x.0.a')] }, { name: { en: 'Evening', de: 'Abend' } }),
                    scene('scene.0.b', { members: [member('x.0.b')] }, { name: { en: 'Morning' } }),
                    scene('scene.0.c', { members: [member('x.0.c')] }, { name: '' }),
                ],
                lang: 'de',
            }).map(u => u.where[0]);
            assert.deepEqual(names, ['Szene "Abend"', 'Szene "Morning"', 'Szene "c"']);
        });

        it('copes with broken scene objects', function () {
            const usages = collectSceneUsages({
                scenes: [
                    null,
                    { _id: 'scene.0.nonative', common: {} },
                    { _id: 'scene.0.nomembers', common: { enabled: true }, native: {} },
                    scene('scene.0.nullmember', { members: [null, member('x.0.a')] }),
                ],
            });
            assert.deepEqual(
                usages.map(u => [u.id, u.where.at(-1)]),
                [['x.0.a', 'Member 2']],
            );
        });
    });

    describe('filterStateUsages', function () {
        const usages = collectSceneUsages({
            scenes: [
                scene('scene.0.s1', {
                    onTrue: { trigger: { id: 'a.0.trigger' } },
                    members: [member('a.0.x'), member('a.0.y')],
                }),
                scene('scene.0.s2', { members: [member('a.0.x'), member('a.0.x', { setIfTrue: false, delay: 1000 })] }),
            ],
        });

        it('returns all usages without ids', function () {
            assert.equal(filterStateUsages(usages).length, 5);
            assert.equal(filterStateUsages(usages, []).length, 5);
        });

        it('returns only the usages of the requested IDs, one per place', function () {
            assert.deepEqual(
                filterStateUsages(usages, ['a.0.x']).map(u => [u.objectId, u.where.at(-1)]),
                [
                    ['scene.0.s1', 'Member 1'],
                    ['scene.0.s2', 'Member 1'],
                    ['scene.0.s2', 'Member 2'],
                ],
            );
            assert.deepEqual(
                filterStateUsages(usages, ['a.0.trigger', 'a.0.y']).map(u => u.id),
                ['a.0.y', 'a.0.trigger'],
            );
        });

        it('matches only exact IDs: neither the parent nor a pattern', function () {
            assert.deepEqual(filterStateUsages(usages, ['a.0']), []);
            assert.deepEqual(filterStateUsages(usages, ['a.0.*']), []);
            assert.deepEqual(filterStateUsages(usages, ['b.0.x']), []);
        });
    });

    describe('the message of the adapter', function () {
        const state = id => ({ _id: id, type: 'state', common: { type: 'boolean', write: true }, native: {} });
        let objects;
        let adapter;

        beforeEach(async function () {
            objects = {
                'scene.0.kitchen': scene('scene.0.kitchen', {
                    members: [
                        member('a.0.off', { disabled: true }),
                        {
                            enums: {
                                rooms: ['enum.rooms.kitchen'],
                                funcs: [],
                                others: [],
                                exclude: ['a.0.excluded'],
                                type: 'boolean',
                                delay: 0,
                            },
                            setIfTrue: true,
                        },
                        member('a.0.single'),
                    ],
                }),
                'scene.0.disabled': scene(
                    'scene.0.disabled',
                    { onTrue: { trigger: { id: 'a.0.button' } }, members: [member('a.0.single')] },
                    { enabled: false },
                ),
                'scene.0.other': scene(
                    'scene.0.other',
                    { members: [member('a.0.single')] },
                    { engine: 'system.adapter.scenes.1' },
                ),
                'enum.rooms.kitchen': {
                    _id: 'enum.rooms.kitchen',
                    type: 'enum',
                    common: { name: 'Kitchen', members: ['a.0.l1', 'a.0.l2', 'a.0.excluded'] },
                    native: {},
                },
                'a.0.l1': state('a.0.l1'),
                'a.0.l2': state('a.0.l2'),
                'a.0.excluded': state('a.0.excluded'),
            };
            adapter = createAdapter(objects);
            adapter.loading = adapter.main();
            await adapter.loading;
        });

        it('answers before the start with an error', async function () {
            const answer = await createAdapter({}).getStateUsages({ lang: 'en' });
            // the adapter runs in its own context: compare the plain data
            assert.deepEqual(JSON.parse(JSON.stringify(answer)), {
                version: 1,
                usages: [],
                error: 'The instance is still starting',
            });
        });

        it('reports the stored scenes of this instance with the states taken from the room', async function () {
            const answer = await adapter.getStateUsages({ lang: 'en' });
            assert.equal(answer.version, 1);
            assert.equal(answer.error, undefined);
            assert.deepEqual(
                answer.usages.map(u => [u.objectId, u.id, u.where.slice(1).join(' / '), u.active, u.runtime]),
                [
                    ['scene.0.kitchen', 'a.0.off', 'Member 1', false, undefined],
                    ['scene.0.kitchen', 'enum.rooms.kitchen', 'Member 2', undefined, undefined],
                    ['scene.0.kitchen', 'a.0.l1', 'Member 2', undefined, true],
                    ['scene.0.kitchen', 'a.0.l2', 'Member 2', undefined, true],
                    ['scene.0.kitchen', 'a.0.single', 'Member 3', undefined, undefined],
                    ['scene.0.disabled', 'a.0.single', 'Member 1', false, undefined],
                    ['scene.0.disabled', 'a.0.button', 'Trigger', false, undefined],
                ],
            );
        });

        it('filters by ids and answers the message', async function () {
            await adapter.onMessage({
                command: 'getStateUsages',
                from: 'system.adapter.admin.0',
                callback: { id: 1 },
                message: { ids: ['a.0.single', 7], lang: 'de' },
            });
            assert.equal(adapter.sent.length, 1);
            const { to, command, message, callback } = adapter.sent[0];
            assert.equal(to, 'system.adapter.admin.0');
            assert.equal(command, 'getStateUsages');
            assert.deepEqual(callback, { id: 1 });
            assert.deepEqual(
                message.usages.map(u => [u.objectId, u.where.join(' / ')]),
                [
                    ['scene.0.kitchen', 'Szene "kitchen" / Mitglied 3'],
                    ['scene.0.disabled', 'Szene "disabled" / Mitglied 1'],
                ],
            );
        });

        it('keeps the list until the scenes change', async function () {
            const first = await adapter.getStateUsages({ lang: 'en' });
            const again = await adapter.getStateUsages({});
            assert.equal(adapter.stateUsages.get('en').length, first.usages.length);
            assert.deepEqual(again.usages, first.usages);
            assert.equal(adapter.stateUsages.size, 1);

            // a scene of this instance that does not run is deleted: no restart, but it is gone
            adapter.onObjectChange('scene.0.disabled', null);
            assert.equal(adapter.stateUsages.size, 0);
            const after = await adapter.getStateUsages({ lang: 'en' });
            assert.deepEqual([...new Set(after.usages.map(u => u.objectId))], ['scene.0.kitchen']);
        });

        it('rebuilds the list when a running scene changes', async function () {
            await adapter.getStateUsages({ lang: 'en' });
            objects['scene.0.kitchen'].native.members.push(member('a.0.new'));
            adapter.onObjectChange('scene.0.kitchen', objects['scene.0.kitchen']);
            const answer = await adapter.getStateUsages({ ids: ['a.0.new'], lang: 'en' });
            assert.deepEqual(
                answer.usages.map(u => u.where.join(' / ')),
                ['Scene "kitchen" / Member 4'],
            );
        });
    });
});
