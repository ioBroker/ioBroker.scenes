/**
 * What the scenes report to the system health of admin (message `getHealth`, `common.supportedMessages.health`): what
 * only the adapter knows. A finding is a condition, not an event: it is reported as long as it is true, and admin
 * drops it when it is no longer reported.
 *
 * admin checks by itself whether the states of the scenes exist (`getStateUsages`) and whether the instance runs, so
 * these are not reported here.
 */
import type { SceneObject, SceneTrigger } from '../types';

type Languages = 'en' | 'de' | 'ru' | 'pt' | 'nl' | 'fr' | 'it' | 'es' | 'pl' | 'uk' | 'zh-cn';
type Texts = Record<Languages, string>;

/** One finding, as admin wants it */
export interface HealthFinding {
    check: string;
    severity: 'error' | 'warning' | 'info';
    lens?: 'running' | 'config' | 'devices' | 'security' | 'recovery' | 'tidy';
    subject?: string;
    title: Texts;
    message: Texts;
    link?: string;
}

/** A cron rule that node-schedule refused */
export interface InvalidCron {
    /** The rule of TRUE (`onTrue.cron`) or of FALSE (`onFalse.cron`) */
    isTrue: boolean;
    cron: string;
}

/** What the adapter knows, see {@link healthFindings} */
export interface HealthInput {
    /** Every scene of this instance as it is stored, the disabled ones too */
    scenes: SceneObject[];
    /** The IDs of the scenes that run: enabled and with enabled members */
    running: string[];
    /** The cron rules that could not be scheduled, by scene ID */
    invalidCrons?: Record<string, InvalidCron[]>;
    /** The members from rooms and functions that found no state to switch, by scene ID: their index in the scene */
    emptyEnumMembers?: Record<string, number[]>;
    /** The admin tab of the scenes; default `tab-scenes` */
    tab?: string;
}

/** The conditions `checkTrigger()` knows; without one it compares with `==` */
export const TRIGGER_CONDITIONS: (string | undefined)[] = [undefined, '==', '!=', '>', '<', '>=', '<=', 'update'];

/** admin takes at most this many findings of an instance */
const MAX_FINDINGS = 20;

const LANGUAGES: Languages[] = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

const TEXTS: Record<string, Texts> = {
    sceneDisabledByLoopTitle: {
        en: 'Scenes switched off because of a loop',
        de: 'Wegen einer Schleife abgeschaltete Szenen',
        ru: 'Сцены, отключённые из-за зацикливания',
        pt: 'Cenas desligadas por causa de um ciclo',
        nl: 'Scènes uitgeschakeld vanwege een lus',
        fr: "Scènes désactivées à cause d'une boucle",
        it: 'Scene disattivate a causa di un ciclo',
        es: 'Escenas desactivadas por un bucle',
        pl: 'Sceny wyłączone z powodu pętli',
        uk: 'Сцени, вимкнені через зациклення',
        'zh-cn': '因循环而被关闭的场景',
    },
    sceneDisabledByLoop: {
        en: 'The scene was activated {count} times in {seconds} s and switched off on {date}. It probably writes a state that triggers it again: correct this and enable the scene',
        de: 'Die Szene wurde {count}-mal in {seconds} s aktiviert und am {date} abgeschaltet. Wahrscheinlich schreibt sie einen Datenpunkt, der sie erneut auslöst: das beheben und die Szene wieder aktivieren',
        ru: 'Сцена была активирована {count} раз за {seconds} с и отключена {date}. Вероятно, она записывает состояние, которое снова её запускает: исправьте это и включите сцену',
        pt: 'A cena foi ativada {count} vezes em {seconds} s e desligada em {date}. Provavelmente escreve um estado que a volta a acionar: corrija isso e ative a cena',
        nl: 'De scène is {count} keer in {seconds} s geactiveerd en op {date} uitgeschakeld. Waarschijnlijk schrijft ze een state die haar opnieuw activeert: los dit op en schakel de scène weer in',
        fr: 'La scène a été activée {count} fois en {seconds} s et désactivée le {date}. Elle écrit probablement un état qui la déclenche à nouveau : corrigez cela et réactivez la scène',
        it: 'La scena è stata attivata {count} volte in {seconds} s e disattivata il {date}. Probabilmente scrive uno stato che la riattiva: correggi questo e riattiva la scena',
        es: 'La escena se activó {count} veces en {seconds} s y se desactivó el {date}. Probablemente escribe un estado que la vuelve a activar: corrígelo y activa de nuevo la escena',
        pl: 'Scena została aktywowana {count} razy w ciągu {seconds} s i wyłączona {date}. Prawdopodobnie zapisuje stan, który ponownie ją wyzwala: popraw to i włącz scenę ponownie',
        uk: 'Сцену було активовано {count} разів за {seconds} с і вимкнено {date}. Ймовірно, вона записує стан, який знову її запускає: виправте це й увімкніть сцену знову',
        'zh-cn':
            '该场景在 {seconds} 秒内被激活了 {count} 次，已于 {date} 被关闭。它可能写入了一个会再次触发自身的状态：请修正后重新启用该场景',
    },
    invalidCronTitle: {
        en: 'Scenes with a schedule that cannot run',
        de: 'Szenen mit einem Zeitplan, der nicht laufen kann',
        ru: 'Сцены с расписанием, которое не может выполняться',
        pt: 'Cenas com um horário que não pode ser executado',
        nl: 'Scènes met een tijdschema dat niet kan worden uitgevoerd',
        fr: "Scènes avec une planification qui ne peut pas s'exécuter",
        it: 'Scene con una pianificazione che non può essere eseguita',
        es: 'Escenas con una programación que no puede ejecutarse',
        pl: 'Sceny z harmonogramem, który nie może działać',
        uk: 'Сцени з розкладом, який не може виконуватися',
        'zh-cn': '定时计划无法运行的场景',
    },
    invalidCron: {
        en: 'The schedule {list} is invalid or never due: the scene is not activated by time',
        de: 'Der Zeitplan {list} ist ungültig oder wird nie fällig: die Szene wird nicht zeitgesteuert aktiviert',
        ru: 'Расписание {list} недействительно или никогда не наступит: сцена не активируется по времени',
        pt: 'O horário {list} é inválido ou nunca ocorre: a cena não é ativada por tempo',
        nl: 'Het tijdschema {list} is ongeldig of valt nooit: de scène wordt niet op basis van tijd geactiveerd',
        fr: "La planification {list} est invalide ou n'arrive jamais : la scène n'est pas activée selon l'heure",
        it: 'La pianificazione {list} non è valida o non scatta mai: la scena non viene attivata a tempo',
        es: 'La programación {list} no es válida o nunca se cumple: la escena no se activa por tiempo',
        pl: 'Harmonogram {list} jest nieprawidłowy lub nigdy nie nastąpi: scena nie jest aktywowana czasowo',
        uk: 'Розклад {list} недійсний або ніколи не настане: сцена не активується за часом',
        'zh-cn': '定时计划 {list} 无效或永远不会到期：该场景不会按时间激活',
    },
    unsupportedConditionTitle: {
        en: 'Scenes with a trigger condition that is not supported',
        de: 'Szenen mit einer nicht unterstützten Auslösebedingung',
        ru: 'Сцены с неподдерживаемым условием триггера',
        pt: 'Cenas com uma condição de gatilho não suportada',
        nl: 'Scènes met een niet-ondersteunde triggervoorwaarde',
        fr: 'Scènes avec une condition de déclenchement non prise en charge',
        it: 'Scene con una condizione di trigger non supportata',
        es: 'Escenas con una condición de disparador no compatible',
        pl: 'Sceny z nieobsługiwanym warunkiem wyzwalacza',
        uk: 'Сцени з непідтримуваною умовою тригера',
        'zh-cn': '触发条件不受支持的场景',
    },
    unsupportedCondition: {
        en: 'The trigger uses the condition {list}, which the adapter does not know: the trigger never activates the scene',
        de: 'Der Auslöser nutzt die Bedingung {list}, die der Adapter nicht kennt: der Auslöser aktiviert die Szene nie',
        ru: 'Триггер использует условие {list}, которое адаптер не знает: триггер никогда не активирует сцену',
        pt: 'O gatilho usa a condição {list}, que o adaptador não conhece: o gatilho nunca ativa a cena',
        nl: 'De trigger gebruikt de voorwaarde {list}, die de adapter niet kent: de trigger activeert de scène nooit',
        fr: "Le déclencheur utilise la condition {list}, que l'adaptateur ne connaît pas : il n'active jamais la scène",
        it: "Il trigger usa la condizione {list}, che l'adattatore non conosce: il trigger non attiva mai la scena",
        es: 'El disparador usa la condición {list}, que el adaptador no conoce: el disparador nunca activa la escena',
        pl: 'Wyzwalacz używa warunku {list}, którego adapter nie zna: wyzwalacz nigdy nie aktywuje sceny',
        uk: 'Тригер використовує умову {list}, яку адаптер не знає: тригер ніколи не активує сцену',
        'zh-cn': '触发器使用了适配器不认识的条件 {list}：该触发器永远不会激活场景',
    },
    enumMemberEmptyTitle: {
        en: 'Scene members from rooms and functions without devices',
        de: 'Szenen-Mitglieder aus Räumen und Funktionen ohne Geräte',
        ru: 'Элементы сцен из комнат и функций без устройств',
        pt: 'Membros de cenas de divisões e funções sem dispositivos',
        nl: 'Scèneleden uit ruimtes en functies zonder apparaten',
        fr: 'Membres de scènes issus de pièces et fonctions sans appareils',
        it: 'Membri di scene da stanze e funzioni senza dispositivi',
        es: 'Miembros de escenas de habitaciones y funciones sin dispositivos',
        pl: 'Elementy scen z pomieszczeń i funkcji bez urządzeń',
        uk: 'Елементи сцен із кімнат і функцій без пристроїв',
        'zh-cn': '来自房间和功能但没有设备的场景成员',
    },
    enumMemberEmpty: {
        en: 'Member {members} takes its states from rooms and functions, but finds none to switch: it does nothing',
        de: 'Mitglied {members} nimmt seine Datenpunkte aus Räumen und Funktionen, findet aber keine zum Schalten: es bewirkt nichts',
        ru: 'Элемент {members} берёт состояния из комнат и функций, но не находит ни одного для переключения: он ничего не делает',
        pt: 'O membro {members} obtém os seus estados de divisões e funções, mas não encontra nenhum para comutar: não faz nada',
        nl: 'Lid {members} haalt zijn states uit ruimtes en functies, maar vindt er geen om te schakelen: het doet niets',
        fr: "Le membre {members} prend ses états dans des pièces et fonctions, mais n'en trouve aucun à commuter : il ne fait rien",
        it: 'Il membro {members} prende i suoi stati da stanze e funzioni, ma non ne trova nessuno da commutare: non fa nulla',
        es: 'El miembro {members} toma sus estados de habitaciones y funciones, pero no encuentra ninguno que conmutar: no hace nada',
        pl: 'Element {members} pobiera stany z pomieszczeń i funkcji, ale nie znajduje żadnego do przełączenia: nic nie robi',
        uk: 'Елемент {members} бере стани з кімнат і функцій, але не знаходить жодного для перемикання: він нічого не робить',
        'zh-cn': '成员 {members} 从房间和功能中获取状态，但没有找到可切换的状态：它不起任何作用',
    },
    enumMembersEmpty: {
        en: 'Members {members} take their states from rooms and functions, but find none to switch: they do nothing',
        de: 'Die Mitglieder {members} nehmen ihre Datenpunkte aus Räumen und Funktionen, finden aber keine zum Schalten: sie bewirken nichts',
        ru: 'Элементы {members} берут состояния из комнат и функций, но не находят ни одного для переключения: они ничего не делают',
        pt: 'Os membros {members} obtêm os seus estados de divisões e funções, mas não encontram nenhum para comutar: não fazem nada',
        nl: 'De leden {members} halen hun states uit ruimtes en functies, maar vinden er geen om te schakelen: ze doen niets',
        fr: "Les membres {members} prennent leurs états dans des pièces et fonctions, mais n'en trouvent aucun à commuter : ils ne font rien",
        it: 'I membri {members} prendono i loro stati da stanze e funzioni, ma non ne trovano nessuno da commutare: non fanno nulla',
        es: 'Los miembros {members} toman sus estados de habitaciones y funciones, pero no encuentran ninguno que conmutar: no hacen nada',
        pl: 'Elementy {members} pobierają stany z pomieszczeń i funkcji, ale nie znajdują żadnego do przełączenia: nic nie robią',
        uk: 'Елементи {members} беруть стани з кімнат і функцій, але не знаходять жодного для перемикання: вони нічого не роблять',
        'zh-cn': '成员 {members} 从房间和功能中获取状态，但没有找到可切换的状态：它们不起任何作用',
    },
};

/**
 * A text in all languages with its placeholders `{name}` replaced
 *
 * @param texts the text in all languages
 * @param values the values of the placeholders, the same in all languages or by language
 */
function fill(texts: Texts, values: Record<string, string | ((lang: Languages) => string)>): Texts {
    const result = {} as Texts;
    for (const lang of LANGUAGES) {
        result[lang] = texts[lang].replace(/\{(\w+)}/g, (all, name: string) => {
            const value = values[name];
            return value === undefined ? all : typeof value === 'function' ? value(lang) : value;
        });
    }
    return result;
}

/** The day in the format of the language, in the time zone of the system */
function formatDay(ts: number, lang: Languages): string {
    const date = new Date(ts);
    try {
        return date.toLocaleDateString(lang === 'zh-cn' ? 'zh-CN' : lang);
    } catch {
        return date.toISOString().substring(0, 10);
    }
}

/** `"<value>"`, and for a group whether it is the one of TRUE or FALSE */
function quoteList(items: { isTrue: boolean; value: string }[], isGroup: boolean): string {
    const withPart = isGroup || items.some(item => !item.isTrue);
    return items.map(item => `"${item.value}"${withPart ? ` (${item.isTrue ? 'TRUE' : 'FALSE'})` : ''}`).join(', ');
}

/** The condition of a trigger as it is shown */
function conditionText(condition: unknown): string {
    return typeof condition === 'string' ? condition : (JSON.stringify(condition) ?? String(condition));
}

/** The trigger of TRUE and of FALSE whose condition `checkTrigger()` does not know, like `initTrueFalse()` sees them */
function unsupportedConditions(scene: SceneObject): { isTrue: boolean; value: string }[] {
    const result: { isTrue: boolean; value: string }[] = [];
    const parts: [boolean, SceneTrigger | undefined][] = [
        [true, scene.native?.onTrue],
        [false, scene.native?.onFalse],
    ];
    for (const [isTrue, part] of parts) {
        if (!part || part.enabled === false || !part.trigger?.id) {
            continue;
        }
        if (!TRIGGER_CONDITIONS.includes(part.trigger.condition)) {
            result.push({ isTrue, value: conditionText(part.trigger.condition) });
        }
    }
    return result;
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

/**
 * The findings of the adapter now: errors first, at most 20
 *
 * @param input what the adapter knows
 */
export function healthFindings(input: HealthInput): HealthFinding[] {
    const tab = input.tab || 'tab-scenes';
    const running = new Set(input.running);
    const findings: HealthFinding[] = [];

    for (const scene of input.scenes) {
        if (!scene?._id) {
            continue;
        }
        const id = scene._id;
        const link = `#${tab}/${encodeURIComponent(id)}`;
        const isGroup = !!scene.native?.onFalse?.enabled && !scene.native.virtualGroup;

        const marker = scene.native?.disabledByLoop;
        if (!scene.common?.enabled && marker && typeof marker === 'object' && typeof marker.ts === 'number') {
            const seconds = Math.round((Number(marker.interval) || 0) / 100) / 10;
            findings.push({
                check: 'sceneDisabledByLoop',
                severity: 'warning',
                lens: 'config',
                subject: id,
                title: TEXTS.sceneDisabledByLoopTitle,
                message: fill(TEXTS.sceneDisabledByLoop, {
                    count: String(Number(marker.count) || 0),
                    seconds: String(seconds),
                    date: lang => formatDay(marker.ts, lang),
                }),
                link,
            });
        }

        if (!running.has(id)) {
            // a scene that does not run has no schedule and no trigger
            continue;
        }

        const crons = input.invalidCrons?.[id];
        if (crons?.length) {
            findings.push({
                check: 'invalidCron',
                severity: 'error',
                lens: 'config',
                subject: id,
                title: TEXTS.invalidCronTitle,
                message: fill(TEXTS.invalidCron, {
                    list: quoteList(
                        crons.map(item => ({ isTrue: item.isTrue, value: item.cron })),
                        isGroup,
                    ),
                }),
                link,
            });
        }

        const conditions = unsupportedConditions(scene);
        if (conditions.length) {
            findings.push({
                check: 'unsupportedCondition',
                severity: 'error',
                lens: 'config',
                subject: id,
                title: TEXTS.unsupportedConditionTitle,
                message: fill(TEXTS.unsupportedCondition, { list: quoteList(conditions, isGroup) }),
                link,
            });
        }

        const empty = [...new Set(input.emptyEnumMembers?.[id] || [])].sort((a, b) => a - b);
        if (empty.length) {
            findings.push({
                check: 'enumMemberEmpty',
                severity: 'warning',
                lens: 'config',
                subject: id,
                title: TEXTS.enumMemberEmptyTitle,
                message: fill(empty.length === 1 ? TEXTS.enumMemberEmpty : TEXTS.enumMembersEmpty, {
                    members: empty.map(index => index + 1).join(', '),
                }),
                link,
            });
        }
    }

    // stable: in the order of the scenes within each severity
    return findings
        .map((finding, index) => ({ finding, index }))
        .sort((a, b) => SEVERITY_ORDER[a.finding.severity] - SEVERITY_ORDER[b.finding.severity] || a.index - b.index)
        .slice(0, MAX_FINDINGS)
        .map(item => item.finding);
}
