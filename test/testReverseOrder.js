'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const { getMembersSchedule } = require('../build/lib/delays');

function createAdapter() {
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
    return adapterModule.exports();
}

describe('Reverse order on FALSE (issue #446)', function () {
    const members = [
        { id: 'alias.0.Displays', setIfTrue: true, setIfFalse: false, delay: 0 },
        { id: 'alias.0.AudioInterface', setIfTrue: true, setIfFalse: false, delay: 1500 },
        { id: 'alias.0.AudioMixer', setIfTrue: true, setIfFalse: false, delay: 3000 },
        { id: 'alias.0.Loudspeakers', setIfTrue: true, setIfFalse: false, delay: 5500 },
    ];

    it('keeps the delays and the order without the option', function () {
        assert.deepEqual(JSON.parse(JSON.stringify(getMembersSchedule(members))), {
            delays: [0, 1500, 3000, 5500],
            order: [0, 1, 2, 3],
        });
    });

    it('mirrors the delays with the option', function () {
        assert.deepEqual(JSON.parse(JSON.stringify(getMembersSchedule(members, true))), {
            delays: [5500, 4000, 2500, 0],
            order: [1, 2, 3, 0],
        });
    });

    it('mirrors the stacked delays', function () {
        const stacked = [
            { setIfFalse: false, delay: 100, stackNextDelays: true },
            { setIfFalse: false, delay: 200 },
            { setIfFalse: false, delay: 300 },
        ];
        assert.deepEqual(getMembersSchedule(stacked).delays, [100, 300, 600]);
        assert.deepEqual(getMembersSchedule(stacked, true).delays, [500, 300, 0]);
    });

    it('processes the members without a delay in reverse order', function () {
        const noDelays = [{ setIfFalse: false }, { setIfFalse: false }, { setIfFalse: false, delay: 0 }];
        assert.deepEqual(JSON.parse(JSON.stringify(getMembersSchedule(noDelays, true))), {
            delays: [0, 0, 0],
            order: [2, 1, 0],
        });
    });

    it('ignores the members, that are not written, for the largest delay', function () {
        const isWritten = member => member.setIfFalse !== null && member.setIfFalse !== undefined;
        const partly = [...members.slice(0, 3), { ...members[3], setIfFalse: null }];
        assert.deepEqual(getMembersSchedule(partly, true, isWritten).delays, [3000, 1500, 0, 0]);
    });

    describe('activateScene', function () {
        const sceneId = 'scene.0.office';
        let adapter;
        let written;

        function wait(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }

        function createScene(native) {
            adapter.scenes[sceneId] = {
                native: {
                    virtualGroup: false,
                    burstInterval: 0,
                    members: [
                        { id: 'a', setIfTrue: true, setIfFalse: false, delay: 0 },
                        { id: 'b', setIfTrue: true, setIfFalse: false, delay: 60 },
                        { id: 'c', setIfTrue: true, setIfFalse: false, delay: 120 },
                    ],
                    ...native,
                },
            };
        }

        async function run(isTrue) {
            adapter.activateScene(sceneId, isTrue);
            await wait(250);
            return written.filter(item => !item.id.startsWith('scene.')).map(item => item.id);
        }

        beforeEach(function () {
            adapter = createAdapter();
            adapter.log = { debug() {}, info() {}, warn() {}, error() {} };
            written = [];
            adapter.setForeignState = (id, val, ack) => written.push({ id, val, ack: !!ack });
            // the members are written with setForeignStateAsync (#572)
            adapter.setForeignStateAsync = async (id, val, ack) => {
                written.push({ id, val, ack: !!ack });
            };
        });

        it('writes the members in reverse order on FALSE', async function () {
            createScene({ onFalse: { enabled: true, reverseOrder: true } });
            assert.deepEqual(await run(false), ['c', 'b', 'a']);
        });

        it('keeps the order on TRUE', async function () {
            createScene({ onFalse: { enabled: true, reverseOrder: true } });
            assert.deepEqual(await run(true), ['a', 'b', 'c']);
        });

        it('keeps the order on FALSE without the option', async function () {
            createScene({ onFalse: { enabled: true } });
            assert.deepEqual(await run(false), ['a', 'b', 'c']);
        });

        it('writes the members in reverse order with a burst interval', async function () {
            createScene({
                onFalse: { enabled: true, reverseOrder: true },
                burstInterval: 30,
                members: [
                    { id: 'a', setIfTrue: true, setIfFalse: false },
                    { id: 'b', setIfTrue: true, setIfFalse: false },
                    { id: 'c', setIfTrue: true, setIfFalse: false },
                ],
            });
            assert.deepEqual(await run(false), ['c', 'b', 'a']);
        });
    });
});
