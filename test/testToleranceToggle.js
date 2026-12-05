'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const { isValueReached } = require('../build/lib/compare');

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
    const adapter = adapterModule.exports();
    adapter.log = { debug() {}, info() {}, warn() {}, error() {} };
    return adapter;
}

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

describe('Tolerance with direction (issue #334)', function () {
    describe('isValueReached', function () {
        it('compares in both directions by default', function () {
            assert.equal(isValueReached(80, 75, 5), true);
            assert.equal(isValueReached(80, 85, 5), true);
            assert.equal(isValueReached(80, 86, 5), false);
            assert.equal(isValueReached(80, 74, 5, 'both'), false);
        });

        it('allows only greater values with "above"', function () {
            assert.equal(isValueReached(80, 80, 20, 'above'), true);
            assert.equal(isValueReached(80, 100, 20, 'above'), true);
            assert.equal(isValueReached(80, 101, 20, 'above'), false);
            assert.equal(isValueReached(80, 79, 20, 'above'), false);
        });

        it('allows only smaller values with "below"', function () {
            assert.equal(isValueReached(50, 20, 30, 'below'), true);
            assert.equal(isValueReached(50, 40, 30, 'below'), true);
            assert.equal(isValueReached(50, 60, 30, 'below'), false);
            assert.equal(isValueReached(50, 19, 30, 'below'), false);
        });

        it('uses the absolute value of a negative tolerance', function () {
            assert.equal(isValueReached(50, 40, -30), true);
            assert.equal(isValueReached(50, 40, -30, 'below'), true);
        });

        it('compares numbers given as strings', function () {
            assert.equal(isValueReached('80', '95', 20, 'above'), true);
        });

        it('needs equal values without a tolerance', function () {
            assert.equal(isValueReached(80, 80), true);
            assert.equal(isValueReached(80, '80'), true);
            assert.equal(isValueReached(80, 81), false);
            assert.equal(isValueReached(80, 81, 0, 'above'), false);
            assert.equal(isValueReached('TRUE', true), true);
            assert.equal(isValueReached(true, false), false);
        });
    });

    describe('state of the scene', function () {
        const sceneId = 'scene.0.darken';
        let adapter;

        async function getSceneValue(actual, member) {
            adapter.scenes[sceneId] = {
                native: {
                    virtualGroup: false,
                    onFalse: { enabled: true },
                    members: [{ id: 'blind', setIfTrue: 80, setIfFalse: 0, actual, ...member }],
                },
            };
            adapter.sceneValue[sceneId] = { val: null, ack: false };
            adapter.checkScene(sceneId);
            await wait(300);
            return adapter.sceneValue[sceneId].val;
        }

        beforeEach(function () {
            adapter = createAdapter();
            adapter.setForeignStateAsync = async () => {};
        });

        it('is TRUE for a blind above the setpoint with "above"', async function () {
            assert.equal(await getSceneValue(100, { setIfTrueTolerance: 20, setIfTrueToleranceMode: 'above' }), true);
        });

        it('is not TRUE for a blind below the setpoint with "above"', async function () {
            assert.equal(
                await getSceneValue(70, { setIfTrueTolerance: 20, setIfTrueToleranceMode: 'above' }),
                'uncertain',
            );
        });

        it('keeps the tolerance in both directions without a mode', async function () {
            assert.equal(await getSceneValue(70, { setIfTrueTolerance: 20 }), true);
        });

        it('uses the direction of the tolerance by FALSE', async function () {
            assert.equal(await getSceneValue(5, { setIfFalseTolerance: 10, setIfFalseToleranceMode: 'above' }), false);
        });
    });

    describe('do not overwrite', function () {
        const sceneId = 'scene.0.darken';
        let adapter;
        let written;

        async function activate(actual, member) {
            adapter.scenes[sceneId] = {
                native: {
                    virtualGroup: false,
                    burstInterval: 0,
                    onFalse: { enabled: true },
                    members: [
                        {
                            id: 'blind',
                            setIfTrue: 80,
                            setIfFalse: 0,
                            delay: 0,
                            doNotOverwrite: true,
                            ...member,
                        },
                    ],
                },
            };
            adapter.getForeignState = (id, cb) => cb(null, { val: actual, ack: true });
            adapter.activateScene(sceneId, true);
            await wait(50);
            return written.filter(item => item.id === 'blind').map(item => item.val);
        }

        beforeEach(function () {
            adapter = createAdapter();
            written = [];
            adapter.setForeignState = (id, val) => written.push({ id, val });
            adapter.setForeignStateAsync = async (id, val) => {
                written.push({ id, val });
            };
        });

        it('does not move a blind, that is already within the tolerance', async function () {
            assert.deepEqual(await activate(100, { setIfTrueTolerance: 20, setIfTrueToleranceMode: 'above' }), []);
        });

        it('writes a blind outside the tolerance', async function () {
            assert.deepEqual(await activate(50, { setIfTrueTolerance: 20, setIfTrueToleranceMode: 'above' }), [80]);
        });

        it('uses the tolerance in both directions without a mode', async function () {
            assert.deepEqual(await activate(75, { setIfTrueTolerance: 5 }), []);
        });

        it('writes on any difference without a tolerance', async function () {
            assert.deepEqual(await activate(79, {}), [80]);
            written = [];
            assert.deepEqual(await activate(80, {}), []);
        });

        it('writes if the member has no value yet', async function () {
            assert.deepEqual(await activate(null, { setIfTrueTolerance: 100 }), [80]);
        });
    });
});

describe('Toggle the scene by the trigger (issue #388)', function () {
    const sceneId = 'scene.0.livingRoom';
    let adapter;
    let activations;

    function createScene(native) {
        adapter.scenes[sceneId] = {
            native: {
                virtualGroup: false,
                onTrue: { enabled: true, trigger: { id: 'button', condition: '==', value: '1', toggle: true } },
                onFalse: { enabled: true, trigger: {} },
                members: [],
                ...native,
            },
        };
    }

    function press(sceneValue) {
        adapter.sceneValue[sceneId] = { val: sceneValue, ack: true };
        activations = [];
        const state = { val: 1, ack: true };
        adapter.checkTrigger(sceneId, 'button', state, true, true);
        adapter.checkTrigger(sceneId, 'button', state, false, true);
        return activations;
    }

    beforeEach(function () {
        adapter = createAdapter();
        adapter.activateScene = (id, value) => activations.push(value);
    });

    it('switches a TRUE scene to FALSE', function () {
        createScene();
        assert.deepEqual(press(true), [false]);
    });

    it('switches a FALSE scene to TRUE', function () {
        createScene();
        assert.deepEqual(press(false), [true]);
    });

    it('switches an uncertain scene to TRUE', function () {
        createScene();
        assert.deepEqual(press('uncertain'), [true]);
    });

    it('only activates the scene without the values for FALSE', function () {
        createScene({ onFalse: { enabled: false, trigger: {} } });
        assert.deepEqual(press(true), [true]);
    });

    it('activates the scene as before without the option', function () {
        createScene({ onTrue: { enabled: true, trigger: { id: 'button', condition: '==', value: '1' } } });
        assert.deepEqual(press(true), [true]);
    });

    it('does not toggle, if the condition does not match', function () {
        createScene({
            onTrue: { enabled: true, trigger: { id: 'button', condition: '==', value: '2', toggle: true } },
        });
        assert.deepEqual(press(true), []);
    });

    it('lets the trigger for FALSE work as before', function () {
        createScene({
            onTrue: { enabled: true, trigger: { id: 'button', condition: '==', value: '1', toggle: true } },
            onFalse: { enabled: true, trigger: { id: 'button', condition: '==', value: '1' } },
        });
        // the trigger for FALSE reacts on the same value, so the scene goes TRUE and then FALSE (documented)
        assert.deepEqual(press(false), [true, false]);
    });
});
