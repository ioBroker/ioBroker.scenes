const path = require('node:path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Runs the adapter with a real js-controller
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('Scene', getHarness => {
            const sceneId = 'scene.0.test';
            const members = ['0_userdata.0.lamp1', '0_userdata.0.lamp2'];
            let harness;

            async function waitForValue(id, value) {
                let state;
                for (let i = 0; i < 50; i++) {
                    state = await harness.states.getStateAsync(id);
                    if (state?.val === value) {
                        return state;
                    }
                    await delay(100);
                }
                assert.fail(`${id} is ${JSON.stringify(state)} and not ${value}`);
            }

            before(async function () {
                this.timeout(60_000);
                harness = getHarness();
                for (const id of members) {
                    await harness.objects.setObjectAsync(id, {
                        type: 'state',
                        common: { name: id, type: 'boolean', role: 'switch', read: true, write: true },
                        native: {},
                    });
                    await harness.states.setStateAsync(id, { val: false, ack: true });
                }
                await harness.objects.setObjectAsync(sceneId, {
                    type: 'state',
                    common: {
                        name: 'test',
                        type: 'boolean',
                        role: 'scene.state',
                        read: true,
                        write: true,
                        enabled: true,
                        engine: 'system.adapter.scenes.0',
                    },
                    native: {
                        onTrue: { trigger: {}, cron: null, astro: null },
                        onFalse: { enabled: true, trigger: {}, cron: null, astro: null },
                        members: [
                            { id: members[0], setIfTrue: true, setIfFalse: false },
                            { id: members[1], setIfTrue: true, setIfFalse: false, delay: 300 },
                        ],
                    },
                });
                await harness.startAdapterAndWait();
                // the scene gets its first value when it is loaded
                await waitForValue(sceneId, false);
            });

            it('sets the members of an activated scene, also the delayed one', async function () {
                this.timeout(20_000);
                await harness.states.setStateAsync(sceneId, { val: true, ack: false });
                const first = await waitForValue(members[0], true);
                const second = await waitForValue(members[1], true);
                assert.ok(second.ts - first.ts >= 250, `delay of ${second.ts - first.ts} ms`);
            });

            it('shows when a member is changed by hand, and resets the members with false', async function () {
                this.timeout(20_000);
                for (const id of members) {
                    await harness.states.setStateAsync(id, { val: true, ack: true });
                }
                await waitForValue(sceneId, true);
                await harness.states.setStateAsync(members[0], { val: false, ack: true });
                await waitForValue(sceneId, 'uncertain');

                await harness.states.setStateAsync(sceneId, { val: false, ack: false });
                await waitForValue(members[1], false);
            });
        });
    },
});
