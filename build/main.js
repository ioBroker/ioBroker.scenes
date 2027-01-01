"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScenesAdapter = void 0;
// Copyright Bluefox <dogafox@gmail.com> 2015-2025
//
const adapter_core_1 = require("@iobroker/adapter-core");
const node_schedule_1 = __importDefault(require("node-schedule"));
const type_detector_1 = __importStar(require("@iobroker/type-detector"));
const help_1 = require("./lib/help");
const delays_1 = require("./lib/delays");
const compare_1 = require("./lib/compare");
const stateUsages_1 = require("./lib/stateUsages");
const health_1 = require("./lib/health");
const NAMES = {
    [type_detector_1.Types.airCondition]: { boolean: 'POWER', number: 'SET' },
    [type_detector_1.Types.blind]: { number: 'SET' },
    [type_detector_1.Types.cie]: { string: 'CIE', boolean: 'ON' },
    [type_detector_1.Types.ct]: { number: 'TEMPERATURE', boolean: 'ON' },
    [type_detector_1.Types.dimmer]: { boolean: 'ON_SET', number: 'SET' },
    [type_detector_1.Types.gate]: { boolean: 'SET' },
    [type_detector_1.Types.hue]: { boolean: 'ON', number: 'DIMMER|BRIGHTNESS' },
    [type_detector_1.Types.slider]: { number: 'SET' },
    [type_detector_1.Types.light]: { boolean: 'SET' },
    //    [Types.lock]: {boolean: 'SET'}, // not supported yet
    [type_detector_1.Types.media]: { boolean: 'STATE' },
    [type_detector_1.Types.rgb]: { boolean: 'ON', number: 'DIMMER|BRIGHTNESS' },
    [type_detector_1.Types.rgbSingle]: { boolean: 'ON', string: 'RGB' },
    [type_detector_1.Types.rgbwSingle]: { boolean: 'ON', string: 'RGBW' },
    [type_detector_1.Types.socket]: { boolean: 'SET' },
    [type_detector_1.Types.vacuumCleaner]: { boolean: 'POWER' },
    [type_detector_1.Types.volume]: { boolean: 'SET' },
    [type_detector_1.Types.volumeGroup]: { boolean: 'SET' },
};
/**
 * Check if the enum member matches the filter of the enum settings.
 * The filter is a case-insensitive regular expression, that is checked against the ID and all names of the object.
 *
 * @param id ID of the enum member
 * @param obj object of the enum member
 * @param filter regular expression
 */
function matchesEnumFilter(id, obj, filter) {
    if (filter.test(id)) {
        return true;
    }
    const name = obj?.common?.name;
    if (!name) {
        return false;
    }
    if (typeof name === 'object') {
        return Object.values(name).some(text => typeof text === 'string' && filter.test(text));
    }
    return filter.test(name);
}
/**
 * How many activations of one scene are allowed within DEFAULT_LOOP_PROTECTION_INTERVAL by default.
 * A real loop produces thousands of activations per second, so the limit is high enough,
 * that a user, who moves a slider of a number scene, does not disable his scene by accident.
 */
const DEFAULT_LOOP_PROTECTION_COUNT = 100;
/** Default length of the time window for the loop protection in ms */
const DEFAULT_LOOP_PROTECTION_INTERVAL = 10000;
class ScenesAdapter extends adapter_core_1.Adapter {
    scenesTimeout = {};
    hasEnums = false;
    enumsRecord = {};
    scenes = {};
    counts = {};
    sceneValue = {};
    subscription = null;
    ids = {};
    triggers = {};
    timers = {};
    checkTimers = {};
    cronTasks = {};
    tIndex = 1; // never ending counter
    // last seen value of every trigger state, to detect real value changes
    triggerValues = {};
    // timestamps of the last activations of a scene, used by the loop protection
    activations = {};
    // scenes that were switched off by the loop protection and wait for the object update
    blockedScenes = [];
    /** The scene objects of this instance as they are stored, the disabled ones too: the source of getStateUsages */
    sceneObjects = {};
    /** The usages of all scenes by language, built on the first request after the scenes were loaded */
    stateUsages = new Map();
    /** Loading of the scenes (main), null before the start */
    loading = null;
    /** The cron rules that node-schedule refused at the last start, by scene ID: for the system health of admin */
    invalidCrons = {};
    /** The members from rooms and functions that found no state at the last start, by scene ID: their index */
    emptyEnumMembers = {};
    constructor(options = {}) {
        super({
            ...options,
            name: 'scenes',
            strictObjectChecks: false, // because existing scenes have type 'boolean'. But it can have value 'uncertain'
            unload: cb => {
                // in the compact mode the process goes on, so no schedule and no delayed command may run anymore
                this.stopTimers();
                Object.keys(this.scenesTimeout).forEach(id => this.scenesTimeout[id] && clearTimeout(this.scenesTimeout[id]));
                this.scenesTimeout = {};
                cb && cb();
            },
            stateChange: (id, state) => this.onStateChange(id, state),
            objectChange: (id, obj) => this.onObjectChange(id, obj),
            ready: async () => {
                // On the slave of a redundant pair everything is loaded, but only the master activates scenes
                await this.redundancy?.whenActive?.();
                this.loading = this.main();
                await this.loading;
                // before the subscription, so that the cleaned objects do not restart the scenes
                await this.forgetLoopsOfEnabledScenes();
                this.subscribeForeignObjects('scene.*');
                this.subscribeForeignObjects('enum.*');
            },
            message: async (obj) => this.onMessage(obj),
        });
    }
    onStateChange(id, state) {
        if (state &&
            !state.ack &&
            this.scenes[id] &&
            !this.scenes[id].native.virtualGroup &&
            typeof state.val === 'string' &&
            state.val.trim().toLowerCase() === 'stop') {
            // virtual groups get "stop" as normal value, e.g., for media players
            this.stopScene(id);
            // restore the value of the scene
            void this.setForeignStateAsync(id, this.sceneValue[id]?.val ?? null, true);
            return;
        }
        if (state) {
            if (this.scenes[id]) {
                this.sceneValue[id] = { val: state.val, ack: state.ack };
            }
            if (!state.ack) {
                if (this.scenes[id]) {
                    if (this.scenes[id].native.virtualGroup) {
                        this.activateScene(id, state.val);
                    }
                    else {
                        let val = typeof state.val === 'string' ? state.val.toLowerCase() : state.val;
                        if (val === 'true') {
                            val = true;
                        }
                        if (val === 'false') {
                            val = false;
                        }
                        if (val === '0') {
                            val = 0;
                        }
                        if (val) {
                            // activate a scene
                            this.activateScene(id, true);
                        }
                        else if (this.scenes[id].native.onFalse && this.scenes[id].native.onFalse.enabled) {
                            this.activateScene(id, false);
                        }
                    }
                }
            }
            if (this.ids[id]) {
                for (let s = 0; s < this.ids[id].length; s++) {
                    this.checkScene(this.ids[id][s], id, state);
                }
            }
            if (this.triggers[id]) {
                // detect the change only once per update, as one state can be the trigger of many scenes
                const isChanged = this.rememberTriggerValue(id, state);
                for (let t = 0; t < this.triggers[id].length; t++) {
                    this.checkTrigger(this.triggers[id][t], id, state, true, isChanged);
                    this.checkTrigger(this.triggers[id][t], id, state, false, isChanged);
                }
            }
        }
    }
    onObjectChange(id, obj) {
        if (id.startsWith('scene.')) {
            const sceneObj = obj;
            if (sceneObj?.common?.engine === `system.adapter.${this.namespace}` &&
                sceneObj.common.enabled &&
                sceneObj.native?.disabledByLoop) {
                // enabled again: the reason, why the loop protection switched it off, is gone.
                // The cleaned object restarts the scenes, when it is written
                void this.forgetLoop(id);
                return;
            }
            if (this.scenes[id]) {
                this.restartAdapter();
            }
            else if (obj && obj.common?.engine === `system.adapter.${this.namespace}`) {
                this.restartAdapter();
            }
            else if (this.sceneObjects[id]) {
                // a scene of this instance, that did not run, was deleted or moved to another instance
                delete this.sceneObjects[id];
                this.stateUsages.clear();
            }
        }
        else if (id.startsWith('enum.') && this.hasEnums) {
            this.restartAdapter();
        }
    }
    /**
     * The state IDs that the members from rooms and functions were expanded to at the start:
     * by scene ID and the index of the member in the stored scene
     */
    getResolvedEnumIds() {
        const result = {};
        for (const [sceneId, scene] of Object.entries(this.scenes)) {
            const stored = this.sceneObjects[sceneId]?.native?.members;
            for (const member of scene.native.members) {
                if (member.id && member.position !== undefined && stored?.[member.position]?.enums) {
                    ((result[sceneId] ||= {})[member.position] ||= []).push(member.id);
                }
            }
        }
        return result;
    }
    /**
     * Where the scenes of this instance use states and objects: the answer to `getStateUsages` (`StateUsagesAnswer`
     * of js-controller). The list of all usages is built once per language and kept until the scenes are loaded again.
     *
     * @param request `{ids?, lang?}`: only the usages of these IDs, the texts in this language
     */
    async getStateUsages(request) {
        if (!this.loading) {
            return { version: 1, usages: [], error: 'The instance is still starting' };
        }
        try {
            await this.loading;
        }
        catch (e) {
            return { version: 1, usages: [], error: `Cannot read the scenes: ${e}` };
        }
        const { ids, lang } = (request && typeof request === 'object' ? request : {});
        const language = (typeof lang === 'string' && lang ? lang : 'en');
        let usages = this.stateUsages.get(language);
        if (!usages) {
            usages = (0, stateUsages_1.collectSceneUsages)({
                scenes: Object.values(this.sceneObjects),
                resolved: this.getResolvedEnumIds(),
                lang: language,
            });
            this.stateUsages.set(language, usages);
        }
        return {
            version: 1,
            usages: (0, stateUsages_1.filterStateUsages)(usages, Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && !!id) : undefined),
        };
    }
    /**
     * Removes the reason, why the loop protection switched a scene off, after the scene was enabled again, and restarts
     * the scenes, if nothing was written
     *
     * @param sceneId ID of the scene
     */
    async forgetLoop(sceneId) {
        try {
            const sceneObj = (await this.getForeignObjectAsync(sceneId));
            if (sceneObj?.common?.enabled && sceneObj.native?.disabledByLoop) {
                delete sceneObj.native.disabledByLoop;
                delete sceneObj.ts;
                // its change restarts the scenes
                await this.setForeignObjectAsync(sceneId, sceneObj);
                return;
            }
        }
        catch (e) {
            this.log.error(`Cannot update scene "${sceneId}": ${e instanceof Error ? e.message : e}`);
        }
        this.restartAdapter();
    }
    /** The scenes, that were enabled again while the adapter did not run, lose the reason of the loop protection */
    async forgetLoopsOfEnabledScenes() {
        for (const [sceneId, stored] of Object.entries(this.sceneObjects)) {
            if (!stored.common?.enabled || !stored.native?.disabledByLoop) {
                continue;
            }
            try {
                const sceneObj = (await this.getForeignObjectAsync(sceneId));
                if (sceneObj?.common?.enabled && sceneObj.native?.disabledByLoop) {
                    delete sceneObj.native.disabledByLoop;
                    delete sceneObj.ts;
                    await this.setForeignObjectAsync(sceneId, sceneObj);
                }
                delete stored.native.disabledByLoop;
            }
            catch (e) {
                this.log.error(`Cannot update scene "${sceneId}": ${e instanceof Error ? e.message : e}`);
            }
        }
    }
    /**
     * What admin shows in its system health (`getHealth`, `common.supportedMessages.health`): from what the adapter
     * found at its last start, without reading anything
     */
    async getHealth() {
        if (!this.loading) {
            return [];
        }
        try {
            await this.loading;
        }
        catch {
            return [];
        }
        return (0, health_1.healthFindings)({
            scenes: Object.values(this.sceneObjects),
            running: Object.keys(this.scenes),
            invalidCrons: this.invalidCrons,
            emptyEnumMembers: this.emptyEnumMembers,
        });
    }
    async onMessage(obj) {
        if (obj?.command === 'help') {
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, { help: help_1.HELP, commands: help_1.COMMANDS }, obj.callback);
            }
            return;
        }
        if (obj?.command === 'getStateUsages') {
            // admin asks where the scenes use states and objects (common.supportedMessages.stateUsages):
            // without ids for all of them whenever its object browser opens, so the answer comes from a cache
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, await this.getStateUsages(obj.message), obj.callback);
            }
            return;
        }
        if (obj?.command === 'getHealth') {
            // the system health of admin asks during its deep check
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, await this.getHealth(), obj.callback);
            }
            return;
        }
        if (!obj || !obj.message) {
            return;
        }
        if (typeof obj.message === 'string' && obj.message.startsWith('{')) {
            try {
                obj.message = JSON.parse(obj.message);
            }
            catch {
                this.log.error(`Cannot parse message: ${obj.message}`);
                this.sendTo(obj.from, obj.command, { error: 'Cannot parse message' }, obj.callback);
                return;
            }
        }
        let sceneId;
        if (typeof obj.message === 'string') {
            sceneId = obj.message;
        }
        else if (obj.message && obj.message.sceneId) {
            sceneId = obj.message.sceneId;
        }
        if (!sceneId) {
            this.log.error(`Cannot find scene ID in message: ${JSON.stringify(obj.message)}`);
            this.sendTo(obj.from, obj.command, { error: 'No scene ID' }, obj.callback);
            return;
        }
        if (sceneId && obj.command === 'save') {
            let isForTrue = true;
            if (typeof obj.message === 'object' && obj.message.isForTrue !== undefined) {
                isForTrue = obj.message.isForTrue;
            }
            try {
                const allSaved = await this.saveScene(obj.message.sceneId, isForTrue);
                this.sendTo(obj.from, obj.command, { result: 'Current states saved', allSaved }, obj.callback);
            }
            catch (err) {
                this.sendTo(obj.from, obj.command, { error: err }, obj.callback);
            }
        }
        else if (obj.command === 'enable') {
            let sceneObj;
            try {
                sceneObj = (await this.getForeignObjectAsync(sceneId));
            }
            catch (e) {
                this.log.error(`Cannot get scene: ${e}`);
                this.sendTo(obj.from, obj.command, { error: `Cannot get scene: ${e}` }, obj.callback);
                return;
            }
            if (sceneObj) {
                if (!sceneObj.common.enabled) {
                    sceneObj.common.enabled = true;
                    // the loop protection does not count anymore
                    if (sceneObj.native?.disabledByLoop) {
                        delete sceneObj.native.disabledByLoop;
                    }
                    delete sceneObj.ts;
                    await this.setForeignObjectAsync(sceneObj._id, sceneObj);
                    this.sendTo(obj.from, obj.command, { result: 'Scene was enabled' }, obj.callback);
                }
                else {
                    this.sendTo(obj.from, obj.command, { warning: 'Scene already enabled' }, obj.callback);
                }
            }
            else {
                this.sendTo(obj.from, obj.command, { error: 'Scene not found' }, obj.callback);
            }
        }
        else if (obj.command === 'disable') {
            let sceneObj;
            try {
                sceneObj = (await this.getForeignObjectAsync(sceneId));
            }
            catch (e) {
                this.log.error(`Cannot get scene: ${e}`);
                this.sendTo(obj.from, obj.command, { error: `Cannot get scene: ${e}` }, obj.callback);
                return;
            }
            if (sceneObj) {
                if (sceneObj.common.enabled !== false) {
                    sceneObj.common.enabled = false;
                    delete sceneObj.ts;
                    await this.setForeignObjectAsync(sceneObj._id, sceneObj);
                    this.sendTo(obj.from, obj.command, { result: 'Scene was disabled' }, obj.callback);
                }
                else {
                    this.sendTo(obj.from, obj.command, { warning: 'Scene already disabled' }, obj.callback);
                }
            }
            else {
                this.sendTo(obj.from, obj.command, { error: 'Scene not found' }, obj.callback);
            }
        }
        else if (obj.command === 'stop') {
            if (this.scenes[sceneId]) {
                const count = this.stopScene(sceneId);
                this.sendTo(obj.from, obj.command, { result: `${count} pending commands stopped` }, obj.callback);
            }
            else {
                this.sendTo(obj.from, obj.command, { error: 'Scene not found' }, obj.callback);
            }
        }
    }
    /**
     * Stop all delayed commands of a scene and the commands, that wait for the burst interval.
     * The values, that were already written, are not changed.
     *
     * @param sceneId ID of the scene
     * @returns number of stopped commands
     */
    stopScene(sceneId) {
        let count = 0;
        for (const id of Object.keys(this.timers)) {
            this.timers[id] = this.timers[id].filter(item => {
                if (item.sceneId !== sceneId) {
                    return true;
                }
                clearTimeout(item.timer);
                count++;
                return false;
            });
        }
        // the keys of the burst timers are "<sceneId>_<member index>"
        const prefix = `${sceneId}_`;
        for (const key of Object.keys(this.scenesTimeout)) {
            if (key.startsWith(prefix) && /^\d+$/.test(key.substring(prefix.length)) && this.scenesTimeout[key]) {
                clearTimeout(this.scenesTimeout[key]);
                this.scenesTimeout[key] = null;
                count++;
            }
        }
        this.log.debug(`Scene "${sceneId}" stopped: ${count} pending commands cancelled`);
        return count;
    }
    // expects like: scene.0.blabla
    async saveScene(sceneID, isForTrue) {
        if (isForTrue === undefined) {
            isForTrue = true;
        }
        this.log.debug(`Saving ${sceneID}...`);
        let obj;
        try {
            obj = (await this.getForeignObjectAsync(sceneID));
            delete obj.ts;
        }
        catch (e) {
            this.log.error(`Cannot get scene: ${e}`);
            throw new Error('Scene not found');
        }
        if (obj?.native?.members) {
            let anyNotSaved = false;
            for (let m = 0; m < obj.native.members.length; m++) {
                const member = obj.native.members[m];
                let state;
                if (member.id) {
                    state = await this.getForeignStateAsync(member.id);
                    this.log.debug(`ID ${member.id}=${state ? state.val : state}`);
                }
                else if (member.enums) {
                    // enum => get all states and their values
                    const ids = await this.filterEnumIds(this.getAllEnumIds(member.enums), member.enums, sceneID);
                    const values = [];
                    // copy all settings from the first member
                    for (let i = 0; i < ids.length; i++) {
                        const controlId = await this.getControlState(ids[i], member.enums.type, sceneID);
                        if (!controlId) {
                            continue;
                        }
                        const value = await this.getForeignStateAsync(controlId);
                        if (value) {
                            values.push(value.val);
                        }
                    }
                    // determine common state
                    if (!values.length) {
                        this.log.warn(`No values found for enum member ${m} of (${sceneID})`);
                    }
                    else if (member.enums.type === 'boolean' || member.enums.type === 'string') {
                        // all states must be true or false
                        let val = values[0];
                        for (let i = 1; i < values.length; i++) {
                            if (val !== values[i]) {
                                val = 'uncertain';
                                break;
                            }
                        }
                        state = { val };
                        this.log.info(`Take for member ${m} of (${sceneID}) value "${val}" from ${values.length} states`);
                    }
                    else if (member.enums.type === 'number') {
                        // calculate average
                        let val = parseFloat(values[0]);
                        for (let i = 1; i < values.length; i++) {
                            val += parseFloat(values[i]);
                        }
                        val /= values.length;
                        state = { val };
                        this.log.info(`Take for member ${m} of (${sceneID}) average value "${val}" from ${values.length} states`);
                    }
                }
                if (state?.val !== 'uncertain') {
                    if (isForTrue) {
                        member.setIfTrue = state ? state.val : null;
                    }
                    else {
                        member.setIfFalse = state ? state.val : null;
                    }
                }
                else {
                    anyNotSaved = true;
                }
            }
            try {
                delete obj.ts;
                await this.setForeignObjectAsync(sceneID, obj);
                this.log.info(`Scene ${typeof obj.common.name === 'object' ? obj.common.name.en || '' : obj.common.name} saved`);
                return !anyNotSaved;
            }
            catch (e) {
                this.log.error(`Cannot save scene: ${e}`);
                throw new Error('Cannot save scene');
            }
        }
        else {
            throw new Error(obj ? 'Scene has no members' : 'Scene not found');
        }
    }
    /** Stops the checks of the scenes, the delayed commands and the schedules */
    stopTimers() {
        Object.keys(this.checkTimers).forEach(id => this.checkTimers[id] && clearTimeout(this.checkTimers[id]));
        this.checkTimers = {};
        Object.keys(this.timers).forEach(id => this.timers[id].forEach(tt => tt?.timer && clearTimeout(tt.timer)));
        this.timers = {};
        Object.keys(this.cronTasks).forEach(id => this.cronTasks[id]?.cancel());
        this.cronTasks = {};
    }
    restartAdapter() {
        this.log.info('restartAdapter');
        this.stopTimers();
        if (!this.subscription) {
            this.unsubscribeForeignStates('*');
        }
        else {
            this.unsubscribeForeignStates('scene.*');
            // and for all states
            this.subscription.forEach(pattern => this.unsubscribeForeignStates(pattern));
        }
        this.subscription = null;
        this.scenes = {};
        this.ids = {};
        this.triggers = {};
        this.triggerValues = {};
        this.activations = {};
        this.tIndex = 1;
        this.loading = this.main().catch(e => this.log.error(`Cannot restart adapter: ${e}`));
    }
    // Check if actual states are exactly as desired in the scene
    checkScene(sceneId, stateId, state) {
        if (state && stateId) {
            for (let i = 0; i < this.scenes[sceneId].native.members.length; i++) {
                // if state must be updated
                if (stateId && this.scenes[sceneId].native.members[i].id === stateId) {
                    this.scenes[sceneId].native.members[i].actual = state.val;
                }
            }
        }
        this.checkTimers[sceneId] ||= setTimeout(async (_sceneId) => {
            this.checkTimers[_sceneId] = null;
            let activeTrue = null;
            let activeFalse = null;
            let activeValue = null;
            const sceneObj = this.scenes[_sceneId];
            const sceneObjNative = sceneObj.native;
            const isWithFalse = sceneObjNative.onFalse && sceneObjNative.onFalse.enabled;
            let avgCounter = 0;
            for (let i = 0; i < sceneObjNative.members.length; i++) {
                const member = sceneObjNative.members[i];
                // There are some states
                if (activeTrue === null) {
                    activeTrue = true;
                }
                if (activeFalse === null) {
                    activeFalse = true;
                }
                if (sceneObjNative.virtualGroup) {
                    if (activeValue === 'uncertain') {
                        continue;
                    }
                    if (activeValue === null) {
                        activeValue = member.actual ?? null;
                    }
                    else {
                        if (activeValue != member.actual) {
                            if (sceneObjNative.aggregation === undefined ||
                                sceneObjNative.aggregation === 'uncertain') {
                                activeValue = 'uncertain';
                            }
                            else {
                                if (sceneObjNative.aggregation === 'any') {
                                    activeValue =
                                        activeValue || (member.actual === undefined ? null : member.actual);
                                }
                                else if (sceneObjNative.aggregation === 'min') {
                                    activeValue = Math.min(activeValue, parseFloat(member.actual) || 0);
                                }
                                else if (sceneObjNative.aggregation === 'max') {
                                    activeValue = Math.max(activeValue, parseFloat(member.actual) || 0);
                                }
                                else if (sceneObjNative.aggregation === 'avg') {
                                    activeValue =
                                        parseFloat(activeValue) +
                                            (parseFloat(member.actual) || 0);
                                    avgCounter++;
                                }
                                else if (sceneObjNative.aggregation === 'sum') {
                                    activeValue =
                                        parseFloat(activeValue) +
                                            (parseFloat(member.actual) || 0);
                                }
                            }
                        }
                        else if (sceneObjNative.aggregation === 'avg') {
                            activeValue =
                                parseFloat(activeValue) + (parseFloat(member.actual) || 0);
                            avgCounter++;
                        }
                        else if (sceneObjNative.aggregation === 'sum') {
                            activeValue =
                                parseFloat(activeValue) + (parseFloat(member.actual) || 0);
                        }
                    }
                }
                else {
                    let setIfTrue;
                    let setIfFalse;
                    try {
                        setIfTrue = await this.getSetValue(member.setIfTrue);
                        setIfFalse = await this.getSetValue(member.setIfFalse);
                    }
                    catch (e) {
                        this.log.warn(`Error while getting True/False states: ${e}`);
                    }
                    if (setIfTrue !== null &&
                        setIfTrue !== undefined &&
                        !(0, compare_1.isValueReached)(setIfTrue, member.actual, member.setIfTrueTolerance, member.setIfTrueToleranceMode)) {
                        activeTrue = false;
                    }
                    if (isWithFalse &&
                        setIfFalse !== null &&
                        setIfFalse !== undefined &&
                        !(0, compare_1.isValueReached)(setIfFalse, member.actual, member.setIfFalseTolerance, member.setIfFalseToleranceMode)) {
                        activeFalse = false;
                    }
                }
            }
            try {
                if (sceneObjNative.virtualGroup) {
                    if (activeValue !== null) {
                        if (sceneObjNative.aggregation === 'avg' && avgCounter) {
                            activeValue = (parseFloat(activeValue) || 0) / (avgCounter + 1);
                        }
                        if (this.sceneValue[_sceneId].val !== activeValue || !this.sceneValue[_sceneId].ack) {
                            this.sceneValue[_sceneId].val = activeValue;
                            this.sceneValue[_sceneId].ack = true;
                            await this.setForeignStateAsync(_sceneId, activeValue, true);
                        }
                    }
                }
                else {
                    if (sceneObjNative.onFalse && sceneObjNative.onFalse.enabled) {
                        // The members can match TRUE and FALSE at the same time, e.g., if some states are not changed by FALSE.
                        // In this case keep the current value of the scene and do not jump to TRUE
                        if (activeTrue && activeFalse && this.sceneValue[_sceneId].val === false) {
                            activeTrue = false;
                        }
                        if (activeTrue) {
                            if (this.sceneValue[_sceneId].val !== true || !this.sceneValue[_sceneId].ack) {
                                this.sceneValue[_sceneId].val = true;
                                this.sceneValue[_sceneId].ack = true;
                                await this.setForeignStateAsync(_sceneId, true, true);
                            }
                        }
                        else if (activeFalse) {
                            if (this.sceneValue[_sceneId].val !== false || !this.sceneValue[_sceneId].ack) {
                                this.sceneValue[_sceneId].val = false;
                                this.sceneValue[_sceneId].ack = true;
                                await this.setForeignStateAsync(_sceneId, false, true);
                            }
                        }
                        else {
                            if (this.sceneValue[_sceneId].val !== 'uncertain' || !this.sceneValue[_sceneId].ack) {
                                this.sceneValue[_sceneId].val = 'uncertain';
                                this.sceneValue[_sceneId].ack = true;
                                await this.setForeignStateAsync(_sceneId, 'uncertain', true);
                            }
                        }
                    }
                    else {
                        if (activeTrue !== null) {
                            if (this.sceneValue[_sceneId].val !== activeTrue || !this.sceneValue[_sceneId].ack) {
                                this.sceneValue[_sceneId].val = activeTrue;
                                this.sceneValue[_sceneId].ack = true;
                                await this.setForeignStateAsync(_sceneId, activeTrue, true);
                            }
                        }
                    }
                }
            }
            catch (err) {
                this.log.error(`Can not set requested state ${_sceneId}: ${err instanceof Error ? err.message : err}`);
            }
        }, 200, sceneId);
    }
    /**
     * Remember the actual value of a trigger state and report if it differs from the previously seen one.
     * Used for the "only on change" option, so a state that is written again with the same value does not activate the scene once more.
     *
     * @param stateId ID of the trigger state
     * @param state new state of the trigger
     * @returns true if the value was really changed
     */
    rememberTriggerValue(stateId, state) {
        const isKnown = Object.prototype.hasOwnProperty.call(this.triggerValues, stateId);
        const previousValue = this.triggerValues[stateId];
        this.triggerValues[stateId] = state.val;
        if (!isKnown) {
            // the very first update after start: js-controller sets lc === ts only if the value was really changed
            return state.lc === undefined || state.ts === undefined || state.lc === state.ts;
        }
        return previousValue !== state.val;
    }
    checkTrigger(sceneId, stateId, state, isTrue, isChanged = true) {
        let val;
        let fVal;
        let aVal;
        if (!state) {
            return;
        }
        const triggerObj = isTrue
            ? this.scenes[sceneId].native.onTrue
            : this.scenes[sceneId].native.onFalse;
        if (!triggerObj || triggerObj.enabled === false || !triggerObj.trigger) {
            return;
        }
        const trigger = triggerObj.trigger;
        // With the option "Toggle" (only for the trigger of TRUE), the trigger switches the scene to the opposite value (#388)
        const activate = () => isTrue && trigger.toggle ? this.toggleScene(sceneId) : this.activateScene(sceneId, isTrue);
        if (trigger.id === stateId) {
            // "update" must react on every write, all other conditions may be limited to real value changes
            if (!isChanged && trigger.condition !== 'update' && trigger.onlyOnChange !== false) {
                this.log.debug(`checkTrigger: ignore "${stateId}" for "${sceneId}", because the value (${state.val}) was not changed`);
                return;
            }
            const stateVal = state && state.val !== undefined && state.val !== null ? state.val.toString() : '';
            val = trigger.value;
            this.log.debug(`checkTrigger: ${trigger.id}(${state.val}) ${trigger.condition} ${val === null || val === undefined ? 'null' : val.toString()}`);
            switch (trigger.condition) {
                case undefined:
                case '==':
                    if (val == stateVal) {
                        activate();
                    }
                    break;
                case '!=':
                    if (val != stateVal) {
                        activate();
                    }
                    break;
                case '>':
                    fVal = parseFloat(val);
                    aVal = parseFloat(stateVal);
                    if (fVal.toString() == val && stateVal === aVal.toString()) {
                        if (aVal > fVal) {
                            activate();
                        }
                    }
                    else if (val !== null && val !== undefined && stateVal > val) {
                        activate();
                    }
                    break;
                case '<':
                    fVal = parseFloat(val);
                    aVal = parseFloat(stateVal);
                    if (fVal.toString() == val && stateVal === aVal.toString()) {
                        if (aVal < fVal) {
                            activate();
                        }
                    }
                    else if (val !== null && val !== undefined && stateVal < val) {
                        activate();
                    }
                    break;
                case '>=':
                    fVal = parseFloat(val);
                    aVal = parseFloat(stateVal);
                    if (fVal.toString() == val && stateVal === aVal.toString()) {
                        if (aVal >= fVal) {
                            activate();
                        }
                    }
                    else if (val !== null && val !== undefined && stateVal >= val) {
                        activate();
                    }
                    break;
                case '<=':
                    fVal = parseFloat(val);
                    aVal = parseFloat(stateVal);
                    if (fVal.toString() == val && stateVal === aVal.toString()) {
                        if (aVal <= fVal) {
                            activate();
                        }
                    }
                    else if (val !== null && val !== undefined && stateVal <= val) {
                        activate();
                    }
                    break;
                case 'update':
                    activate();
                    break;
                default:
                    this.log.error(`Unsupported condition: ${trigger.condition}`);
                    break;
            }
        }
    }
    async getSetValue(value) {
        if (value === undefined) {
            return null;
        }
        const m = typeof value === 'string' && value.match(/^\s*{{([^}]*)}}\s*$/);
        if (m) {
            if (!m[1]) {
                throw new Error(`Value did not contain a state ID: ${value}`);
            }
            // try to read setValue from other stateId
            const state = await this.getForeignStateAsync(m[1]);
            if (state) {
                return state.val;
            }
            throw new Error(`State ${m[1]} is empty`);
        }
        return value;
    }
    // Set one state of the scene
    activateSceneState(sceneId, state, isTrue, delay) {
        if (!this.scenes[sceneId]) {
            return this.log.error(`Unexpected error: Scene "${sceneId}" does not exist!`);
        }
        const stateObj = this.scenes[sceneId].native.members[state];
        let desiredValue = null;
        if (!this.scenes[sceneId].native.virtualGroup) {
            if (stateObj) {
                desiredValue = isTrue ? stateObj.setIfTrue : stateObj.setIfFalse;
            }
        }
        else {
            desiredValue = isTrue;
        }
        if (desiredValue === null || desiredValue === undefined) {
            return this.log.debug(`Ignore in "${sceneId}" the ${state} by ${isTrue}, is defined as NULL.`);
        }
        this.getSetValue(desiredValue)
            .then(desiredValue => {
            const memberId = stateObj.id;
            if (!memberId) {
                return;
            }
            const writeMember = (id, value) => {
                void this.setForeignStateAsync(id, value, !!stateObj.ackTrue).catch((error) => {
                    this.log.warn(`Scene "${sceneId}": failed to write "${id}": ${String(error)}`);
                });
            };
            // "Do not overwrite": the member keeps its value if it already has the desired one,
            // within the tolerance and its direction like for the state of the scene (#334)
            const hasDesiredValue = (state, value) => {
                if (!state || state.val === null || state.val === undefined) {
                    return false;
                }
                if (this.scenes[sceneId]?.native.virtualGroup) {
                    return state.val === value;
                }
                return (0, compare_1.isValueReached)(value, state.val, isTrue ? stateObj.setIfTrueTolerance : stateObj.setIfFalseTolerance, isTrue ? stateObj.setIfTrueToleranceMode : stateObj.setIfFalseToleranceMode);
            };
            if (delay) {
                this.timers[memberId] = this.timers[memberId] || [];
                if (stateObj.stopAllDelays && this.timers[memberId].length) {
                    this.log.debug(`Cancel running timers (${this.timers[memberId].length} for ${memberId}`);
                    this.timers[memberId].forEach(item => clearTimeout(item.timer));
                    this.timers[memberId] = [];
                }
                this.tIndex++;
                // Start timeout
                const timer = setTimeout((id, setValue, _tIndex) => {
                    this.log.debug(`Set delayed state for "${sceneId}": ${id} = ${setValue}`);
                    // execute timeout
                    if (stateObj.doNotOverwrite) {
                        void this.getForeignState(id, (err, state) => {
                            // Set new state only if differ from the desired state
                            if (!hasDesiredValue(state, setValue)) {
                                writeMember(id, setValue);
                            }
                        });
                    }
                    else {
                        writeMember(id, setValue);
                    }
                    if (this.timers[id]) {
                        // remove timer from the list
                        for (let r = 0; r < this.timers[id].length; r++) {
                            if (this.timers[id][r].tIndex === _tIndex) {
                                this.timers[id].splice(r, 1);
                                break;
                            }
                        }
                    }
                }, delay, memberId, desiredValue, this.tIndex);
                this.timers[memberId].push({ timer, tIndex: this.tIndex, sceneId });
            }
            else {
                if (stateObj.stopAllDelays && this.timers[memberId] && this.timers[memberId].length) {
                    this.log.debug(`Cancel running timers for "${memberId}" (${this.timers[memberId].length})`);
                    this.timers[memberId].forEach(item => clearTimeout(item.timer));
                    this.timers[memberId] = [];
                }
                // Set the desired state
                if (stateObj.doNotOverwrite) {
                    void this.getForeignState(memberId, (err, state) => {
                        // Set new state only if differ from the desired state
                        if (!hasDesiredValue(state, desiredValue)) {
                            writeMember(memberId, desiredValue);
                        }
                    });
                }
                else {
                    writeMember(memberId, desiredValue);
                }
            }
        })
            .catch(e => this.log.error(`Cannot read setValue from ${String(desiredValue)
            .replace(/^\s*{{/, '')
            .replace(/}}\s*$/, '')}: ${e}`));
    }
    // Set all states of the state with an interval
    activateSceneStates(sceneId, pos, isTrue, interval, schedule, callback) {
        if (!this.scenes[sceneId]) {
            this.log.error(`Unexpected error: Scene "${sceneId}" does not exist!`);
            return callback();
        }
        // index of the member, which is processed at this position
        let state = schedule.order[pos];
        if (state === undefined || !this.scenes[sceneId].native.members[state]) {
            return callback();
        }
        if (!pos) {
            this.activateSceneState(sceneId, state, isTrue, schedule.delays[state]);
            pos++;
            state = schedule.order[pos];
            if (state === undefined || !this.scenes[sceneId].native.members[state]) {
                return callback();
            }
        }
        this.scenesTimeout[`${sceneId}_${state}`] = setTimeout(() => {
            this.scenesTimeout[`${sceneId}_${state}`] = null;
            this.activateSceneState(sceneId, state, isTrue, schedule.delays[state]);
            this.activateSceneStates(sceneId, pos + 1, isTrue, interval, schedule, callback);
        }, interval);
    }
    /**
     * Switch a scene off, because something is wrong with it.
     *
     * @param sceneId ID of the scene
     * @param reason why the scene must be disabled. Used for the log output
     * @param loop the loop protection switched it off: stored in the scene for the system health of admin
     */
    async disableScene(sceneId, reason, loop) {
        this.log.error(`Scene "${sceneId}" will be disabled: ${reason}`);
        try {
            const sceneObj = (await this.getForeignObjectAsync(sceneId));
            if (!sceneObj) {
                return;
            }
            if (sceneObj.common.enabled !== false) {
                sceneObj.common.enabled = false;
                if (loop) {
                    sceneObj.native = sceneObj.native || {};
                    sceneObj.native.disabledByLoop = loop;
                }
                delete sceneObj.ts;
                // the object change restarts the adapter and the disabled scene will not be loaded anymore
                await this.setForeignObjectAsync(sceneId, sceneObj);
            }
        }
        catch (e) {
            this.log.error(`Cannot disable scene "${sceneId}": ${e instanceof Error ? e.message : e}`);
        }
    }
    /**
     * Count the activations of a scene and disable it if it was activated too often in a short time.
     * Normally this means, that the user built a loop: the scene writes a state, that triggers the same scene again.
     *
     * @param sceneId ID of the scene
     * @returns true if the scene is blocked and must not be activated
     */
    checkLoopProtection(sceneId) {
        if (this.blockedScenes.includes(sceneId)) {
            return true;
        }
        const native = this.scenes[sceneId].native;
        if (native.loopProtection === false) {
            return false;
        }
        const interval = parseInt(native.loopProtectionInterval, 10) || DEFAULT_LOOP_PROTECTION_INTERVAL;
        const maxCount = parseInt(native.loopProtectionCount, 10) || DEFAULT_LOOP_PROTECTION_COUNT;
        const now = Date.now();
        const activations = (this.activations[sceneId] ||= []);
        // forget all activations outside of the time window
        while (activations.length && activations[0] <= now - interval) {
            activations.shift();
        }
        activations.push(now);
        if (activations.length <= maxCount) {
            return false;
        }
        // block the scene immediately, as the object change is processed asynchronously
        this.blockedScenes.push(sceneId);
        delete this.activations[sceneId];
        void this.disableScene(sceneId, `it was activated ${activations.length} times in ${interval} ms. Most likely the scene changes a state, that triggers this scene again`, { ts: now, count: activations.length, interval });
        return true;
    }
    /**
     * Activate the scene with the opposite of its current value (#388):
     * FALSE or "uncertain" goes to TRUE, TRUE goes to FALSE.
     * Without the values for FALSE ("Set value if false" disabled) and for virtual groups, the scene is only activated.
     *
     * @param sceneId ID of the scene
     */
    toggleScene(sceneId) {
        const native = this.scenes[sceneId]?.native;
        if (!native) {
            this.log.error(`Unexpected error: Scene "${sceneId}" does not exist!`);
            return;
        }
        const canSwitchOff = !!native.onFalse?.enabled && !native.virtualGroup;
        const isTrue = !canSwitchOff || this.sceneValue[sceneId]?.val !== true;
        this.log.debug(`toggleScene: "${sceneId}" is ${this.sceneValue[sceneId]?.val}, set it to ${isTrue}`);
        this.activateScene(sceneId, isTrue);
    }
    activateScene(sceneId, isTrue) {
        this.log.debug(`activateScene: execute for "${sceneId}" (${isTrue})`);
        if (!this.scenes[sceneId]) {
            this.log.error(`Unexpected error: Scene "${sceneId}" does not exist!`);
            return;
        }
        if (this.checkLoopProtection(sceneId)) {
            return;
        }
        this.scenes[sceneId].native.burstInterval =
            parseInt(this.scenes[sceneId].native.burstInterval, 10) || 0;
        const native = this.scenes[sceneId].native;
        // mirror the delays and the order of the members on FALSE, if desired
        const schedule = (0, delays_1.getMembersSchedule)(native.members, !isTrue && !!native.onFalse?.enabled && !!native.onFalse.reverseOrder, member => !!native.virtualGroup || (member.setIfFalse !== null && member.setIfFalse !== undefined));
        // all commands must be executed without an interval
        if (!this.scenes[sceneId].native.burstInterval) {
            for (const state of schedule.order) {
                this.activateSceneState(sceneId, state, isTrue, schedule.delays[state]);
            }
            if (!this.scenes[sceneId].native.virtualGroup) {
                if (this.scenes[sceneId].native.onFalse && this.scenes[sceneId].native.onFalse.enabled) {
                    if (this.sceneValue[sceneId]?.val !== isTrue || !this.sceneValue[sceneId].ack) {
                        this.log.debug(`activateScene: new state for "${sceneId}" is "${isTrue}"`);
                        if (this.sceneValue[sceneId]) {
                            this.sceneValue[sceneId].val = isTrue;
                            this.sceneValue[sceneId].ack = true;
                        }
                        else {
                            this.sceneValue[sceneId] = { val: isTrue, ack: true };
                        }
                        this.setForeignState(sceneId, isTrue, true);
                    }
                }
                else if (this.sceneValue[sceneId]?.val !== true || !this.sceneValue[sceneId].ack) {
                    this.log.debug(`activateScene: new state for "${sceneId}" is "true"`);
                    if (this.sceneValue[sceneId]) {
                        this.sceneValue[sceneId].val = true;
                        this.sceneValue[sceneId].ack = true;
                    }
                    else {
                        this.sceneValue[sceneId] = { val: true, ack: true };
                    }
                    this.setForeignState(sceneId, true, true);
                }
            }
        }
        else {
            // make some interval between commands
            this.activateSceneStates(sceneId, 0, isTrue, this.scenes[sceneId].native.burstInterval, schedule, () => {
                // possible scene was renamed
                if (!this.scenes[sceneId]) {
                    return;
                }
                if (this.scenes[sceneId].native.onFalse && this.scenes[sceneId].native.onFalse.enabled) {
                    if (this.sceneValue[sceneId]?.val !== isTrue || !this.sceneValue[sceneId].ack) {
                        this.log.debug(`activateScene: new state for "${sceneId}" is "${isTrue}"`);
                        if (this.sceneValue[sceneId]) {
                            this.sceneValue[sceneId].val = isTrue;
                            this.sceneValue[sceneId].ack = true;
                        }
                        else {
                            this.sceneValue[sceneId] = { val: isTrue, ack: true };
                        }
                        this.setForeignState(sceneId, isTrue, true);
                    }
                }
                else if (this.sceneValue[sceneId]?.val !== true || !this.sceneValue[sceneId]?.ack) {
                    this.log.debug(`activateScene: new state for "${sceneId}" is "true"`);
                    if (this.sceneValue[sceneId]) {
                        this.sceneValue[sceneId].val = true;
                        this.sceneValue[sceneId].ack = true;
                    }
                    else {
                        this.sceneValue[sceneId] = { val: true, ack: true };
                    }
                    this.setForeignState(sceneId, true, true);
                }
            });
        }
    }
    getSceneItemState(sceneId, stateNumber) {
        const stateId = this.scenes[sceneId].native.members[stateNumber].id;
        if (!stateId) {
            if (!--this.counts[sceneId]) {
                delete this.counts[sceneId];
                this.checkScene(sceneId);
            }
        }
        else {
            void this.getForeignState(stateId, (_err, state) => {
                // possible scene was renamed
                if (!this.scenes[sceneId]?.native?.members?.[stateNumber]) {
                    return;
                }
                this.scenes[sceneId].native.members[stateNumber].actual = state ? state.val : null;
                // If processing finished
                if (!--this.counts[sceneId]) {
                    delete this.counts[sceneId];
                    this.checkScene(sceneId);
                }
            });
        }
    }
    initTrueFalse(sceneId, isTrue) {
        const usedIds = [];
        const sStruct = isTrue ? this.scenes[sceneId].native.onTrue : this.scenes[sceneId].native.onFalse;
        if (!sStruct || sStruct.enabled === false) {
            return;
        }
        // remember triggers for true
        if (sStruct.trigger?.id) {
            usedIds.push(sStruct.trigger.id);
            this.triggers[sStruct.trigger.id] = this.triggers[sStruct.trigger.id] || [];
            if (!this.triggers[sStruct.trigger.id].includes(sceneId)) {
                this.triggers[sStruct.trigger.id].push(sceneId);
            }
        }
        // initiate cron tasks
        const scheduleName = `${sceneId}_${isTrue}`;
        if (sStruct.cron) {
            this.log.debug(`Initiate cron task for ${sceneId}(${isTrue}): ${sStruct.cron}`);
            if (this.cronTasks[scheduleName]) {
                this.cronTasks[scheduleName].cancel();
                this.cronTasks[scheduleName] = null;
            }
            let job = null;
            try {
                job = node_schedule_1.default.scheduleJob(sStruct.cron, () => {
                    this.log.debug(`cron for ${sceneId}(${isTrue}): ${sStruct.cron}`);
                    this.activateScene(sceneId, isTrue);
                });
            }
            catch (e) {
                this.log.debug(`Cannot parse cron "${sStruct.cron}": ${e}`);
            }
            this.cronTasks[scheduleName] = job;
            if (!job) {
                // node-schedule refuses a rule that is invalid or never due
                this.log.warn(`Cannot schedule "${sStruct.cron}" for ${sceneId}(${isTrue}): invalid or never due`);
                (this.invalidCrons[sceneId] ||= []).push({
                    isTrue,
                    cron: typeof sStruct.cron === 'string' ? sStruct.cron : JSON.stringify(sStruct.cron),
                });
            }
        }
        else if (this.cronTasks[scheduleName]) {
            this.cronTasks[scheduleName].cancel();
            delete this.cronTasks[scheduleName];
        }
        return usedIds;
    }
    /**
     * Remove all IDs, whose ID and names do not match the filter of the enum settings
     *
     * @param ids IDs of the enum members
     * @param enumsSettings settings of the enum member with optional filter
     * @param sceneId ID of the scene, used for the log output
     */
    async filterEnumIds(ids, enumsSettings, sceneId) {
        if (!enumsSettings.filter) {
            return ids;
        }
        let filter;
        try {
            filter = new RegExp(enumsSettings.filter, 'i');
        }
        catch (e) {
            this.log.warn(`Invalid filter "${enumsSettings.filter}" in "${sceneId}" is ignored: ${e}`);
            return ids;
        }
        const result = [];
        for (const id of ids) {
            const obj = await this.getForeignObjectAsync(id);
            if (matchesEnumFilter(id, obj, filter)) {
                result.push(id);
            }
        }
        return result;
    }
    getAllEnumIds(enumsSettings) {
        const ids = [];
        // a deleted room, function or category has no members (admin reports it with getStateUsages)
        enumsSettings.rooms.forEach(roomId => {
            const members = this.enumsRecord[roomId]?.common?.members;
            if (members) {
                for (let r = 0; r < members.length; r++) {
                    if (!ids.includes(members[r])) {
                        ids.push(members[r]);
                    }
                }
            }
        });
        if (!enumsSettings.rooms.length) {
            enumsSettings.funcs.forEach(funcId => {
                const members = this.enumsRecord[funcId]?.common?.members;
                if (members) {
                    for (let r = 0; r < members.length; r++) {
                        if (!ids.includes(members[r])) {
                            ids.push(members[r]);
                        }
                    }
                }
            });
        }
        else if (enumsSettings.funcs.length) {
            for (let i = ids.length - 1; i >= 0; i--) {
                const id = ids[i];
                // find this id in all functions
                if (!enumsSettings.funcs.find(funcId => this.enumsRecord[funcId]?.common?.members?.includes(id))) {
                    ids.splice(i, 1);
                }
            }
        }
        enumsSettings.others.forEach(enumId => {
            const members = this.enumsRecord[enumId]?.common?.members;
            if (members) {
                for (let r = 0; r < members.length; r++) {
                    if (!ids.includes(members[r])) {
                        ids.push(members[r]);
                    }
                }
            }
        });
        for (let e = 0; e < enumsSettings.exclude.length; e++) {
            const index = ids.indexOf(enumsSettings.exclude[e]);
            if (index !== -1) {
                ids.splice(index, 1);
            }
        }
        return ids;
    }
    async findControlState(obj, type) {
        // read all states of the device
        const objs = await this.getObjectViewAsync('system', 'state', {
            startkey: `${obj._id}.\u0000`,
            endkey: `${obj._id}.\u9999`,
        });
        const objects = {};
        objs.rows.forEach(item => (objects[item.id] = item.value));
        objects[obj._id] = obj;
        const keys = Object.keys(objects);
        let found = '';
        // if it is only one state with this type and writable, take it
        for (let i = 0; i < keys.length; i++) {
            const id = keys[i];
            if (objects[id].type === 'state' &&
                objects[id].common.type === type &&
                objects[id].common.write !== false) {
                if (!found) {
                    found = id;
                }
                else {
                    // more than one state with this type
                    found = '';
                    break;
                }
            }
        }
        // else try to use type detector
        const detector = new type_detector_1.default();
        // initialize iobroker type detector
        const usedIds = [];
        const ignoreIndicators = ['UNREACH_STICKY']; // Ignore indicators by name
        const excludedTypes = [type_detector_1.Types.info];
        const options = {
            id: obj._id,
            objects,
            _keysOptional: keys,
            _usedIdsOptional: usedIds,
            ignoreIndicators,
            excludedTypes,
        };
        const controls = detector.detect(options);
        if (controls?.length) {
            // try to find in all controls
            for (let c = 0; c < controls.length; c++) {
                const control = controls[c];
                if (NAMES[control.type]?.[type]) {
                    const names = NAMES[control.type][type].split('|');
                    for (let t = 0; t < names.length; t++) {
                        const st = control.states.find(state => state.name === names[t] && state.id);
                        if (st) {
                            return st.id;
                        }
                    }
                }
            }
        }
        return null;
    }
    async getControlState(id, type, sceneId) {
        const obj = await this.getForeignObjectAsync(id);
        if (!obj) {
            return null;
        }
        if (obj.type !== 'state') {
            if (obj.type === 'channel' || obj.type === 'device' || obj.type === 'folder') {
                // try to use types detector to find the control state
                const controlId = await this.findControlState(obj, type || 'boolean');
                if (!controlId) {
                    this.log.warn(`Cannot find control state of type "${type || 'boolean'}" for "${obj.type}" ${id} in "${sceneId}"`);
                    return null;
                }
                return controlId;
            }
            this.log.warn(`Cannot find control state for ${id} as it is not device or channel`);
            return null;
        }
        return id;
    }
    async enum2scenes(sceneId, index) {
        if (!this.hasEnums) {
            this.hasEnums = true;
            // read enums
            const objs = await this.getObjectViewAsync('system', 'enum', {
                startkey: 'enum.\u0000',
                endkey: 'enum.\u9999',
            });
            this.enumsRecord = {};
            objs.rows.forEach(item => (this.enumsRecord[item.id] = item.value));
        }
        const patternMember = JSON.parse(JSON.stringify(this.scenes[sceneId].native.members[index]));
        const enumsSettings = JSON.parse(JSON.stringify(patternMember.enums));
        delete patternMember.enums;
        // remove this member from a list
        this.scenes[sceneId].native.members.splice(index, 1);
        // collect all IDs in this enum
        const ids = await this.filterEnumIds(this.getAllEnumIds(enumsSettings), enumsSettings, sceneId);
        // copy all settings from the first member
        let added = 0;
        for (let i = 0; i < ids.length; i++) {
            const controlId = await this.getControlState(ids[i], enumsSettings.type, sceneId);
            if (!controlId) {
                continue;
            }
            const newMember = JSON.parse(JSON.stringify(patternMember));
            newMember.id = controlId;
            if (i) {
                newMember.delay = enumsSettings.delay || 0;
            }
            // place this member on the place of index
            this.scenes[sceneId].native.members.splice(index++, 0, newMember);
            added++;
        }
        // the member switches nothing; if a category does not exist anymore, admin reports that already
        const position = patternMember.position;
        const enumIds = [
            ...(enumsSettings.rooms || []),
            ...(enumsSettings.funcs || []),
            ...(enumsSettings.others || []),
        ];
        if (!added && position !== undefined && enumIds.every(enumId => this.enumsRecord[enumId])) {
            this.log.warn(`Member ${position + 1} of "${sceneId}" finds no states in its rooms and functions`);
            (this.emptyEnumMembers[sceneId] ||= []).push(position);
        }
    }
    async initScenes() {
        const countIds = [];
        this.hasEnums = false;
        // list all scenes in Object
        for (const sceneId in this.scenes) {
            if (!Object.prototype.hasOwnProperty.call(this.scenes, sceneId)) {
                continue;
            }
            this.counts[sceneId] = 0;
            this.sceneValue[sceneId] = { val: null, ack: true }; // default state
            // Go through all states in Array
            for (let state = 0; state < this.scenes[sceneId].native.members.length; state++) {
                const stateId = this.scenes[sceneId].native.members[state].id;
                // calculate subscriptions
                if (stateId && !countIds.includes(stateId)) {
                    countIds.push(stateId);
                }
                // remember which scenes uses this state
                if (stateId) {
                    this.ids[stateId] = this.ids[stateId] || [];
                    if (!this.ids[stateId].includes(sceneId)) {
                        this.ids[stateId].push(sceneId);
                    }
                }
                // Convert delay
                if (this.scenes[sceneId].native.members[state].delay) {
                    const delay = parseInt(this.scenes[sceneId].native.members[state].delay, 10) || 0;
                    if ((this.scenes[sceneId].native.members[state].delay || 0).toString() !== delay.toString()) {
                        this.log.error(`Invalid delay for scene "${sceneId}": ${this.scenes[sceneId].native.members[state].delay}`);
                        this.scenes[sceneId].native.members[state].delay = 0;
                    }
                    else {
                        this.scenes[sceneId].native.members[state].delay = delay;
                    }
                }
                else {
                    this.scenes[sceneId].native.members[state].delay = 0;
                }
                /*
                if (this.scenes[sceneId].native.members[state].setIfTrue === undefined || this.scenes[sceneId].native.members[state].setIfTrue === null) {
                    this.scenes[sceneId].native.members[state].setIfTrue = false;
                }
                if (this.scenes[sceneId].native.members[state].setIfFalse === undefined || this.scenes[sceneId].native.members[state].setIfFalse === null) {
                    this.scenes[sceneId].native.members[state].setIfFalse = false;
                }*/
                this.counts[sceneId]++;
                // read actual state
                this.getSceneItemState(sceneId, state);
            }
            if (this.scenes[sceneId].native.onTrue && this.scenes[sceneId].native.onTrue.trigger) {
                if (this.scenes[sceneId].native.onTrue.trigger.value === null ||
                    this.scenes[sceneId].native.onTrue.trigger.value === undefined) {
                    this.scenes[sceneId].native.onTrue.trigger.value = '';
                }
                else {
                    this.scenes[sceneId].native.onTrue.trigger.value =
                        this.scenes[sceneId].native.onTrue.trigger.value.toString();
                }
            }
            if (this.scenes[sceneId].native.onFalse && this.scenes[sceneId].native.onFalse.trigger) {
                if (this.scenes[sceneId].native.onFalse.trigger.value === null ||
                    this.scenes[sceneId].native.onFalse.trigger.value === undefined) {
                    this.scenes[sceneId].native.onFalse.trigger.value = '';
                }
                else {
                    this.scenes[sceneId].native.onFalse.trigger.value =
                        this.scenes[sceneId].native.onFalse.trigger.value.toString();
                }
            }
            // Init trigger, cron and astro for onTrue
            let usedIds = this.initTrueFalse(sceneId, true);
            usedIds?.forEach(id => !countIds.includes(id) && countIds.push(id));
            // Init trigger, cron and astro for onFalse
            usedIds = this.initTrueFalse(sceneId, false);
            usedIds?.forEach(id => !countIds.includes(id) && countIds.push(id));
        }
        // If it is requested more than 20 ids, get all of them
        if (countIds.length > 200) {
            this.log.debug('initScenes: subscribe on all');
            await this.subscribeForeignStatesAsync('*');
        }
        else {
            // subscribe for own scenes
            await this.subscribeForeignStatesAsync('scene.*');
            this.subscription = countIds;
            // and for all states
            for (let i = 0; i < countIds.length; i++) {
                this.log.debug(`initScenes: subscribe on ${countIds[i]}`);
                await this.subscribeForeignStatesAsync(countIds[i]);
            }
        }
    }
    async main() {
        this.invalidCrons = {};
        this.emptyEnumMembers = {};
        // Read all scenes
        const states = (await this.getForeignObjectsAsync('scene.*', 'state'));
        // every scene of this instance as it is stored, also the disabled ones: the source of getStateUsages
        const sceneObjects = {};
        if (states) {
            for (const id in states) {
                if (!Object.prototype.hasOwnProperty.call(states, id)) {
                    continue;
                }
                if (states[id]?.common?.engine === `system.adapter.${this.namespace}`) {
                    sceneObjects[id] = JSON.parse(JSON.stringify(states[id]));
                }
                // ignore if no states involved
                if (!states[id].native?.members?.length) {
                    continue;
                }
                // ignore if a scene is disabled
                if (!states[id].common.enabled) {
                    continue;
                }
                // ignore if another instance
                if (states[id].common.engine !== `system.adapter.${this.namespace}`) {
                    continue;
                }
                this.scenes[id] = states[id];
                this.scenes[id].native = this.scenes[id].native || {};
                // the scene was enabled again, so the loop protection may start from scratch
                const blockedIndex = this.blockedScenes.indexOf(id);
                if (blockedIndex !== -1) {
                    this.blockedScenes.splice(blockedIndex, 1);
                }
                // rename attribute
                if (this.scenes[id].native.burstIntervall !== undefined) {
                    this.scenes[id].native.burstInterval = this.scenes[id].native.burstIntervall;
                    delete this.scenes[id].native.burstIntervall;
                }
                // Remove all disabled scenes
                for (let m = states[id].native.members.length - 1; m >= 0; m--) {
                    if (!this.scenes[id].native.members[m] || states[id].native.members[m].disabled) {
                        this.scenes[id].native.members.splice(m, 1);
                        continue;
                    }
                    // Reset actual state
                    this.scenes[id].native.members[m].actual = null;
                    // the members from rooms and functions keep it, when they are expanded (getStateUsages)
                    this.scenes[id].native.members[m].position = m;
                }
                if (!states[id].native.members.length) {
                    delete this.scenes[id];
                    continue;
                }
                // extend all enums to simple scenes
                let i;
                do {
                    i = this.scenes[id].native.members.findIndex(member => member.enums);
                    if (i !== -1) {
                        await this.enum2scenes(id, i);
                    }
                } while (i !== -1);
            }
        }
        this.sceneObjects = sceneObjects;
        this.stateUsages.clear();
        await this.initScenes();
    }
}
exports.ScenesAdapter = ScenesAdapter;
if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options) => new ScenesAdapter(options);
}
else {
    // otherwise start the instance directly
    (() => new ScenesAdapter())();
}
//# sourceMappingURL=main.js.map