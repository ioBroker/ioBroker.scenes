/**
 * Where the scenes use states and objects - the answer to the message `getStateUsages` that admin sends to every
 * instance with `common.supportedMessages.stateUsages` (`StateUsagesRequest` / `StateUsagesAnswer` of js-controller).
 * admin shows it in the object browser and warns with it before an object is deleted.
 *
 * The usages come from the stored scene objects of this instance:
 * - members: written by the scene and read for the value of the scene
 * - triggers for TRUE and FALSE: their change activates the scene (a cron rule is no ID)
 * - setpoints `{{<state ID>}}`: the value of that state is read (not by virtual groups)
 * - members from rooms and functions: the categories are read, and the states the adapter took from them at its
 *   start are written (seen only at runtime)
 */
import type { SceneMember, SceneObject } from '../types';

export type StateUsageAccess = 'read' | 'write' | 'trigger';

/** One usage as admin expects it (`StateUsage` of js-controller) */
export interface StateUsage {
    /** ID of the state or object */
    id: string;
    /** `id` is a pattern (`*` or `/regex/flags`); scenes use only exact IDs */
    pattern?: boolean;
    access?: StateUsageAccess[];
    /** Breadcrumbs in the language of the request: folders, scene, member or trigger */
    where: string[];
    /** The scene that uses the ID */
    objectId?: string;
    /** admin route to the scene in the scenes tab */
    link?: string;
    /** false if the scene or the member is disabled */
    active?: boolean;
    /** The ID was taken from a room or function at the start of the adapter */
    runtime?: boolean;
}

/** The answer to `getStateUsages` */
export interface StateUsagesAnswer {
    version: 1;
    usages: StateUsage[];
    error?: string;
}

const WORDS: Record<string, ioBroker.Translated> = {
    'Scene "%s"': {
        en: 'Scene "%s"',
        de: 'Szene "%s"',
        ru: 'Сцена "%s"',
        pt: 'Cena "%s"',
        nl: 'Scène "%s"',
        fr: 'Scène "%s"',
        it: 'Scena "%s"',
        es: 'Escena "%s"',
        pl: 'Scena "%s"',
        uk: 'Сцена "%s"',
        'zh-cn': '场景 "%s"',
    },
    'Group "%s"': {
        en: 'Group "%s"',
        de: 'Gruppe "%s"',
        ru: 'Группа "%s"',
        pt: 'Grupo "%s"',
        nl: 'Groep "%s"',
        fr: 'Groupe "%s"',
        it: 'Gruppo "%s"',
        es: 'Grupo "%s"',
        pl: 'Grupa "%s"',
        uk: 'Група "%s"',
        'zh-cn': '组 "%s"',
    },
    'Virtual group "%s"': {
        en: 'Virtual group "%s"',
        de: 'Virtuelle Gruppe "%s"',
        ru: 'Виртуальная группа "%s"',
        pt: 'Grupo virtual "%s"',
        nl: 'Virtuele groep "%s"',
        fr: 'Groupe virtuel "%s"',
        it: 'Gruppo virtuale "%s"',
        es: 'Grupo virtual "%s"',
        pl: 'Grupa wirtualna "%s"',
        uk: 'Віртуальна група "%s"',
        'zh-cn': '虚拟组 "%s"',
    },
    'Member %s': {
        en: 'Member %s',
        de: 'Mitglied %s',
        ru: 'Элемент %s',
        pt: 'Membro %s',
        nl: 'Lid %s',
        fr: 'Membre %s',
        it: 'Membro %s',
        es: 'Miembro %s',
        pl: 'Element %s',
        uk: 'Елемент %s',
        'zh-cn': '成员 %s',
    },
    Trigger: {
        en: 'Trigger',
        de: 'Auslöser',
        ru: 'Триггер',
        pt: 'Gatilho',
        nl: 'Trigger',
        fr: 'Déclencheur',
        it: 'Trigger',
        es: 'Disparador',
        pl: 'Wyzwalacz',
        uk: 'Тригер',
        'zh-cn': '触发器',
    },
    'Trigger for TRUE': {
        en: 'Trigger for TRUE',
        de: 'Auslöser für TRUE',
        ru: 'Триггер для TRUE',
        pt: 'Gatilho para TRUE',
        nl: 'Trigger voor TRUE',
        fr: 'Déclencheur pour TRUE',
        it: 'Trigger per TRUE',
        es: 'Disparador para TRUE',
        pl: 'Wyzwalacz dla TRUE',
        uk: 'Тригер для TRUE',
        'zh-cn': 'TRUE 的触发器',
    },
    'Trigger for FALSE': {
        en: 'Trigger for FALSE',
        de: 'Auslöser für FALSE',
        ru: 'Триггер для FALSE',
        pt: 'Gatilho para FALSE',
        nl: 'Trigger voor FALSE',
        fr: 'Déclencheur pour FALSE',
        it: 'Trigger per FALSE',
        es: 'Disparador para FALSE',
        pl: 'Wyzwalacz dla FALSE',
        uk: 'Тригер для FALSE',
        'zh-cn': 'FALSE 的触发器',
    },
    Setpoint: {
        en: 'Setpoint',
        de: 'Sollwert',
        ru: 'Заданное значение',
        pt: 'Valor desejado',
        nl: 'Gewenste waarde',
        fr: 'Valeur de consigne',
        it: 'Valore desiderato',
        es: 'Valor deseado',
        pl: 'Wartość zadana',
        uk: 'Задане значення',
        'zh-cn': '设定值',
    },
    'Setpoint for TRUE': {
        en: 'Setpoint for TRUE',
        de: 'Sollwert für TRUE',
        ru: 'Заданное значение для TRUE',
        pt: 'Valor desejado para TRUE',
        nl: 'Gewenste waarde voor TRUE',
        fr: 'Valeur de consigne pour TRUE',
        it: 'Valore desiderato per TRUE',
        es: 'Valor deseado para TRUE',
        pl: 'Wartość zadana dla TRUE',
        uk: 'Задане значення для TRUE',
        'zh-cn': 'TRUE 的设定值',
    },
    'Setpoint for FALSE': {
        en: 'Setpoint for FALSE',
        de: 'Sollwert für FALSE',
        ru: 'Заданное значение для FALSE',
        pt: 'Valor desejado para FALSE',
        nl: 'Gewenste waarde voor FALSE',
        fr: 'Valeur de consigne pour FALSE',
        it: 'Valore desiderato per FALSE',
        es: 'Valor deseado para FALSE',
        pl: 'Wartość zadana dla FALSE',
        uk: 'Задане значення для FALSE',
        'zh-cn': 'FALSE 的设定值',
    },
};

/**
 * Translates one of the fixed words, English if the language is unknown
 *
 * @param word the English text, a key of WORDS
 * @param lang the language
 * @param arg replaces `%s`
 */
function translate(word: string, lang: ioBroker.Languages | undefined, arg = ''): string {
    const text = WORDS[word][lang || 'en'] || WORDS[word].en;
    return text.replace('%s', arg);
}

/** A setpoint `{{<state ID>}}`: the adapter writes the value of that state (like `getSetValue` in main.ts) */
const FROM_STATE = /^\s*{{([^}]*)}}\s*$/;

/**
 * The state ID of a setpoint `{{<state ID>}}`, null for a plain value
 *
 * @param value setIfTrue or setIfFalse of a member
 */
function stateOfSetpoint(value: SceneMember['setIfTrue']): string | null {
    const m = typeof value === 'string' ? value.match(FROM_STATE) : null;
    return m?.[1] || null;
}

/**
 * Name of the scene in the language, the last part of its ID if it has none
 *
 * @param obj the scene object
 * @param lang the language
 */
function sceneName(obj: SceneObject, lang: ioBroker.Languages | undefined): string {
    const name = obj.common?.name;
    const fallback = obj._id.split('.').pop() || obj._id;
    if (name && typeof name === 'object') {
        return name[lang || 'en'] || name.en || fallback;
    }
    return name || fallback;
}

/** What `collectSceneUsages` needs */
export interface CollectOptions {
    /** The scene objects of this instance as they are stored, the disabled ones too */
    scenes: SceneObject[];
    /**
     * The state IDs the adapter took at its start from the rooms and functions of a member:
     * by scene ID and the index of the member in `native.members`
     */
    resolved?: Record<string, Record<number, string[]>>;
    lang?: ioBroker.Languages;
    /** The admin tab of the scenes; default `tab-scenes` */
    tab?: string;
}

/**
 * Collects the usages of all scenes: one entry per ID and place (member, trigger, setpoint).
 *
 * @param options the scenes, the IDs from rooms and functions and the language
 */
export function collectSceneUsages(options: CollectOptions): StateUsage[] {
    const { scenes, resolved, lang } = options;
    const tab = options.tab || 'tab-scenes';
    const result: StateUsage[] = [];

    for (const obj of scenes) {
        const native = obj?.native;
        if (!obj?._id || !native) {
            continue;
        }
        const members: (SceneMember | null | undefined)[] = Array.isArray(native.members) ? native.members : [];
        // like main(): a scene runs only if it is enabled and has at least one enabled member
        const running = !!obj.common?.enabled && members.some(member => member && !member.disabled);
        const virtualGroup = !!native.virtualGroup;
        const withFalse = !!native.onFalse?.enabled;

        // scene.0.<folder>.<folder>.<name>: the folders are only parts of the ID
        const folders = obj._id.split('.').slice(2, -1);
        const name = sceneName(obj, lang);
        const label = virtualGroup ? 'Virtual group "%s"' : withFalse ? 'Group "%s"' : 'Scene "%s"';
        const sceneWhere = [...folders, translate(label, lang, name)];
        const link = `#${tab}/${encodeURIComponent(obj._id)}`;

        const add = (
            id: string,
            access: StateUsageAccess[],
            where: string[],
            active: boolean,
            runtime?: boolean,
        ): void => {
            const usage: StateUsage = { id, access, where: [...sceneWhere, ...where], objectId: obj._id, link };
            if (!active) {
                usage.active = false;
            }
            if (runtime) {
                usage.runtime = true;
            }
            result.push(usage);
        };

        members.forEach((member, index) => {
            if (!member) {
                return;
            }
            const active = running && !member.disabled;
            const memberWhere =
                translate('Member %s', lang, String(index + 1)) + (member.desc ? ` (${member.desc})` : '');
            // the scene reads every member for its own value; it writes the member if there is a value for it
            const writes =
                virtualGroup ||
                (member.setIfTrue !== null && member.setIfTrue !== undefined) ||
                (withFalse && member.setIfFalse !== null && member.setIfFalse !== undefined);
            const access: StateUsageAccess[] = writes ? ['write', 'read'] : ['read'];

            if (member.id) {
                add(member.id, access, [memberWhere], active);
            } else if (member.enums) {
                // the adapter reads the rooms and functions at its start and takes their states as members
                const enumIds = [
                    ...(member.enums.rooms || []),
                    ...(member.enums.funcs || []),
                    ...(member.enums.others || []),
                ];
                for (const enumId of new Set(enumIds)) {
                    if (enumId && typeof enumId === 'string') {
                        add(enumId, ['read'], [memberWhere], active);
                    }
                }
                for (const id of new Set(resolved?.[obj._id]?.[index] || [])) {
                    add(id, access, [memberWhere], active, true);
                }
            }

            // setpoints from other states, read like checkScene() does (also the one for FALSE of a scene without
            // FALSE); virtual groups write the value of the group instead
            if (!virtualGroup) {
                const fromTrue = stateOfSetpoint(member.setIfTrue);
                if (fromTrue) {
                    add(
                        fromTrue,
                        ['read'],
                        [memberWhere, translate(withFalse ? 'Setpoint for TRUE' : 'Setpoint', lang)],
                        active,
                    );
                }
                const fromFalse = stateOfSetpoint(member.setIfFalse);
                if (fromFalse) {
                    add(fromFalse, ['read'], [memberWhere, translate('Setpoint for FALSE', lang)], active);
                }
            }
        });

        // like initTrueFalse(): the triggers count unless their part is disabled
        if (native.onTrue && native.onTrue.enabled !== false && native.onTrue.trigger?.id) {
            add(
                native.onTrue.trigger.id,
                ['trigger'],
                [translate(withFalse ? 'Trigger for TRUE' : 'Trigger', lang)],
                running,
            );
        }
        if (native.onFalse && native.onFalse.enabled !== false && native.onFalse.trigger?.id) {
            add(native.onFalse.trigger.id, ['trigger'], [translate('Trigger for FALSE', lang)], running);
        }
    }
    return result;
}

/**
 * Only the usages of these IDs; all if `ids` is not set or empty.
 * Scenes name only exact IDs, so no pattern has to be matched.
 *
 * @param usages all usages
 * @param ids the requested IDs
 */
export function filterStateUsages(usages: StateUsage[], ids?: string[]): StateUsage[] {
    if (!ids?.length) {
        return usages;
    }
    const wanted = new Set(ids);
    return usages.filter(usage => wanted.has(usage.id));
}
