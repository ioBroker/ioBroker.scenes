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
        pt: 'Cenas desativadas devido a um loop',
        nl: 'Scènes uitgeschakeld vanwege een lus',
        fr: "Scènes désactivées à cause d'une boucle",
        it: 'Scene disattivate a causa di un loop',
        es: 'Escenas desactivadas por un bucle',
        pl: 'Sceny wyłączone z powodu pętli',
        uk: 'Сцени, вимкнені через зациклення',
        'zh-cn': '因循环而被关闭的场景',
    },
    sceneDisabledByLoop: {
        en: 'The scene was activated {count} times in {seconds} s and switched off on {date}. It probably writes a state that triggers it again: correct this and enable the scene',
        de: 'Die Szene wurde {count}-mal in {seconds} s aktiviert und am {date} abgeschaltet. Wahrscheinlich schreibt sie einen Zustand, der sie erneut auslöst: das beheben und die Szene wieder aktivieren',
        ru: 'Сцена была активирована {count} раз за {seconds} с и отключена {date}. Вероятно, она записывает состояние, которое снова её запускает: это нужно исправить и включить сцену',
        pt: 'A cena foi ativada {count} vezes em {seconds} s e desativada em {date}. Provavelmente ela grava um estado que a aciona novamente: corrigir isso e reativar a cena',
        nl: 'De scène is {count} keer in {seconds} s geactiveerd en op {date} uitgeschakeld. Waarschijnlijk schrijft ze een toestand die haar opnieuw triggert: dit corrigeren en de scène weer inschakelen',
        fr: 'La scène a été activée {count} fois en {seconds} s et désactivée le {date}. Elle écrit probablement un état qui la déclenche à nouveau : corriger cela et réactiver la scène',
        it: 'La scena è stata attivata {count} volte in {seconds} s e disattivata il {date}. Probabilmente scrive uno stato che la fa scattare di nuovo: correggere il problema e riattivare la scena',
        es: 'La escena se activó {count} veces en {seconds} s y se desactivó el {date}. Probablemente escribe un estado que vuelve a dispararla: corregirlo y volver a activar la escena',
        pl: 'Scena została aktywowana {count} razy w ciągu {seconds} s i wyłączona {date}. Prawdopodobnie zapisuje stan, który ponownie ją wyzwala: należy to poprawić i włączyć scenę',
        uk: 'Сцену було активовано {count} разів за {seconds} с і вимкнено {date}. Імовірно, вона записує стан, який знову її запускає: це потрібно виправити й увімкнути сцену',
        'zh-cn':
            '场景在 {seconds} 秒内被激活 {count} 次，并于 {date} 被关闭。它可能写入了一个会再次触发自身的状态：请修正此问题后启用场景',
    },
    invalidCronTitle: {
        en: 'Scenes with a schedule that cannot run',
        de: 'Szenen mit einem Zeitplan, der nicht laufen kann',
        ru: 'Сцены с расписанием, которое не может сработать',
        pt: 'Cenas com um agendamento que não pode ser executado',
        nl: 'Scènes met een tijdschema dat niet kan worden uitgevoerd',
        fr: "Scènes avec une planification qui ne peut pas s'exécuter",
        it: 'Scene con una pianificazione che non può essere eseguita',
        es: 'Escenas con una programación que no se puede ejecutar',
        pl: 'Sceny z harmonogramem, który nie może zostać wykonany',
        uk: 'Сцени з розкладом, який не може спрацювати',
        'zh-cn': '计划无法执行的场景',
    },
    invalidCron: {
        en: 'The schedule {list} is invalid or never due: the scene is not activated by time',
        de: 'Der Zeitplan {list} ist ungültig oder wird nie fällig: die Szene wird nicht zeitgesteuert aktiviert',
        ru: 'Расписание {list} недопустимо или никогда не срабатывает: сцена не активируется по времени',
        pt: 'O agendamento {list} é inválido ou nunca é executado: a cena não é ativada por horário',
        nl: 'Het tijdschema {list} is ongeldig of wordt nooit uitgevoerd: de scène wordt niet tijdgestuurd geactiveerd',
        fr: "La planification {list} n'est pas valide ou ne s'exécute jamais : la scène n'est pas activée selon l'horaire",
        it: "La pianificazione {list} non è valida o non viene mai eseguita: la scena non viene attivata in base all'orario",
        es: 'La programación {list} no es válida o nunca se cumple: la escena no se activa por horario',
        pl: 'Harmonogram {list} jest nieprawidłowy lub nigdy nie jest wykonywany: scena nie jest aktywowana czasowo',
        uk: 'Розклад {list} недійсний або ніколи не спрацьовує: сцена не активується за часом',
        'zh-cn': '计划 {list} 无效或永远不会到期：场景不会按时间激活',
    },
    unsupportedConditionTitle: {
        en: 'Scenes with a trigger condition that is not supported',
        de: 'Szenen mit einer nicht unterstützten Trigger-Bedingung',
        ru: 'Сцены с неподдерживаемым условием триггера',
        pt: 'Cenas com uma condição de gatilho não suportada',
        nl: 'Scènes met een niet-ondersteunde triggervoorwaarde',
        fr: 'Scènes avec une condition de déclencheur non prise en charge',
        it: 'Scene con una condizione del trigger non supportata',
        es: 'Escenas con una condición de disparador no compatible',
        pl: 'Sceny z nieobsługiwanym warunkiem wyzwalacza',
        uk: 'Сцени з непідтримуваною умовою тригера',
        'zh-cn': '触发器条件不受支持的场景',
    },
    unsupportedCondition: {
        en: 'The trigger uses the condition {list}, which the adapter does not know: the trigger never fires',
        de: 'Der Trigger nutzt die Bedingung {list}, die der Adapter nicht kennt: der Trigger löst nie aus',
        ru: 'Триггер использует условие {list}, которое адаптер не знает: триггер никогда не сработает',
        pt: 'O gatilho usa a condição {list}, que o adaptador não conhece: o gatilho nunca dispara',
        nl: 'De trigger gebruikt de voorwaarde {list}, die de adapter niet kent: de trigger gaat nooit af',
        fr: "Le déclencheur utilise la condition {list}, que l'adaptateur ne connaît pas : le déclencheur ne se déclenche jamais",
        it: "Il trigger usa la condizione {list}, che l'adattatore non conosce: il trigger non scatta mai",
        es: 'El disparador usa la condición {list}, que el adaptador no conoce: el disparador nunca se activa',
        pl: 'Wyzwalacz używa warunku {list}, którego adapter nie zna: wyzwalacz nigdy nie zadziała',
        uk: 'Тригер використовує умову {list}, яку адаптер не знає: тригер ніколи не спрацює',
        'zh-cn': '触发器使用了适配器不认识的条件 {list}：触发器永远不会触发',
    },
    enumMemberEmptyTitle: {
        en: 'Scene members from rooms and functions without devices',
        de: 'Szenen-Mitglieder aus Räumen und Funktionen ohne Geräte',
        ru: 'Элементы сцен из комнат и функций без устройств',
        pt: 'Membros de cena de cômodos e funções sem dispositivos',
        nl: 'Scèneleden uit ruimtes en functies zonder apparaten',
        fr: 'Membres de scène issus de pièces et de fonctions sans appareils',
        it: 'Membri di scena da stanze e funzioni senza dispositivi',
        es: 'Miembros de escena de habitaciones y funciones sin dispositivos',
        pl: 'Elementy scen z pomieszczeń i funkcji bez urządzeń',
        uk: 'Елементи сцен із кімнат і функцій без пристроїв',
        'zh-cn': '来自无设备房间和功能的场景成员',
    },
    enumMemberEmpty: {
        en: 'Member {members} takes its states from rooms and functions, but finds none to switch: it does nothing',
        de: 'Mitglied {members} nimmt seine Zustände aus Räumen und Funktionen, findet aber keine zum Schalten: es bewirkt nichts',
        ru: 'Элемент {members} берёт состояния из комнат и функций, но не находит ни одного для переключения: он ничего не делает',
        pt: 'O membro {members} obtém seus estados de cômodos e funções, mas não encontra nenhum para comutar: não faz nada',
        nl: 'Lid {members} haalt zijn toestanden uit ruimtes en functies, maar vindt er geen om te schakelen: het doet niets',
        fr: "Le membre {members} prend ses états dans des pièces et des fonctions, mais n'en trouve aucun à commuter : il n'a aucun effet",
        it: 'Il membro {members} prende i suoi stati da stanze e funzioni, ma non ne trova nessuno da commutare: non ha alcun effetto',
        es: 'El miembro {members} toma sus estados de habitaciones y funciones, pero no encuentra ninguno que conmutar: no hace nada',
        pl: 'Element {members} pobiera stany z pomieszczeń i funkcji, ale nie znajduje żadnych do przełączenia: nic nie robi',
        uk: 'Елемент {members} бере стани з кімнат і функцій, але не знаходить жодного для перемикання: він нічого не робить',
        'zh-cn': '成员 {members} 从房间和功能获取状态，但找不到可切换的状态：它不起任何作用',
    },
    enumMembersEmpty: {
        en: 'Members {members} take their states from rooms and functions, but find none to switch: they do nothing',
        de: 'Die Mitglieder {members} nehmen ihre Zustände aus Räumen und Funktionen, finden aber keine zum Schalten: sie bewirken nichts',
        ru: 'Элементы {members} берут состояния из комнат и функций, но не находят ни одного для переключения: они ничего не делают',
        pt: 'Os membros {members} obtêm seus estados de cômodos e funções, mas não encontram nenhum para comutar: não fazem nada',
        nl: 'Leden {members} halen hun toestanden uit ruimtes en functies, maar vinden er geen om te schakelen: ze doen niets',
        fr: "Les membres {members} prennent leurs états dans des pièces et des fonctions, mais n'en trouvent aucun à commuter : ils n'ont aucun effet",
        it: 'I membri {members} prendono i loro stati da stanze e funzioni, ma non ne trovano nessuno da commutare: non hanno alcun effetto',
        es: 'Los miembros {members} toman sus estados de habitaciones y funciones, pero no encuentran ninguno que conmutar: no hacen nada',
        pl: 'Elementy {members} pobierają stany z pomieszczeń i funkcji, ale nie znajdują żadnych do przełączenia: nic nie robią',
        uk: 'Елементи {members} беруть стани з кімнат і функцій, але не знаходять жодного для перемикання: вони нічого не роблять',
        'zh-cn': '成员 {members} 从房间和功能获取状态，但找不到可切换的状态：它们不起任何作用',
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
