/** The words the element shows, in the languages of ioBroker */
const EN = {
    chooseScene: 'Choose a scene in the settings',
    notScene: 'Not a scene of the scenes adapter',
    scene: 'Scene',
    uncertain: 'uncertain',
    disabled: 'Disabled',
    activate: 'Activate',
    deactivate: 'Deactivate',
    confirmActivate: 'Are you sure you want to activate this scene?',
    confirmDeactivate: 'Are you sure you want to deactivate this scene?',
    pin: 'PIN',
    wrongPin: 'Wrong PIN',
};

export type WordKey = keyof typeof EN;

const WORDS: Record<string, Record<WordKey, string>> = {
    en: EN,
    de: {
        chooseScene: 'Szene in den Einstellungen wählen',
        notScene: 'Keine Szene des Szenen-Adapters',
        scene: 'Szene',
        uncertain: 'unbestimmt',
        disabled: 'Deaktiviert',
        activate: 'Aktivieren',
        deactivate: 'Deaktivieren',
        confirmActivate: 'Diese Szene wirklich aktivieren?',
        confirmDeactivate: 'Diese Szene wirklich deaktivieren?',
        pin: 'PIN',
        wrongPin: 'Falsche PIN',
    },
    ru: {
        chooseScene: 'Сцену нужно выбрать в настройках',
        notScene: 'Не является сценой адаптера сцен',
        scene: 'Сцена',
        uncertain: 'не определено',
        disabled: 'Выключено',
        activate: 'Активировать',
        deactivate: 'Деактивировать',
        confirmActivate: 'Активировать эту сцену?',
        confirmDeactivate: 'Деактивировать эту сцену?',
        pin: 'PIN-код',
        wrongPin: 'Неверный PIN-код',
    },
    pt: {
        chooseScene: 'Escolher uma cena nas configurações',
        notScene: 'Não é uma cena do adaptador Cenas',
        scene: 'Cena',
        uncertain: 'indeterminado',
        disabled: 'Desativado',
        activate: 'Ativar',
        deactivate: 'Desativar',
        confirmActivate: 'Realmente ativar esta cena?',
        confirmDeactivate: 'Realmente desativar esta cena?',
        pin: 'PIN',
        wrongPin: 'PIN incorreto',
    },
    nl: {
        chooseScene: 'Scène kiezen in de instellingen',
        notScene: 'Geen scène van de Scènes-adapter',
        scene: 'Scène',
        uncertain: 'onbepaald',
        disabled: 'Uitgeschakeld',
        activate: 'Activeren',
        deactivate: 'Deactiveren',
        confirmActivate: 'Deze scène echt activeren?',
        confirmDeactivate: 'Deze scène echt deactiveren?',
        pin: 'Pincode',
        wrongPin: 'Verkeerde pincode',
    },
    fr: {
        chooseScene: 'Choisir une scène dans les paramètres',
        notScene: "Pas une scène de l'adaptateur Scènes",
        scene: 'Scène',
        uncertain: 'indéterminé',
        disabled: 'Désactivé',
        activate: 'Activer',
        deactivate: 'Désactiver',
        confirmActivate: 'Activer vraiment cette scène ?',
        confirmDeactivate: 'Désactiver vraiment cette scène ?',
        pin: 'Code PIN',
        wrongPin: 'Code PIN incorrect',
    },
    it: {
        chooseScene: 'Scegliere una scena nelle impostazioni',
        notScene: "Non è una scena dell'adattatore Scene",
        scene: 'Scena',
        uncertain: 'indeterminato',
        disabled: 'Disattivato',
        activate: 'Attiva',
        deactivate: 'Disattiva',
        confirmActivate: 'Attivare davvero questa scena?',
        confirmDeactivate: 'Disattivare davvero questa scena?',
        pin: 'PIN',
        wrongPin: 'PIN errato',
    },
    es: {
        chooseScene: 'Elegir una escena en la configuración',
        notScene: 'No es una escena del adaptador Escenas',
        scene: 'Escena',
        uncertain: 'indeterminado',
        disabled: 'Desactivado',
        activate: 'Activar',
        deactivate: 'Desactivar',
        confirmActivate: '¿Activar realmente esta escena?',
        confirmDeactivate: '¿Desactivar realmente esta escena?',
        pin: 'PIN',
        wrongPin: 'PIN incorrecto',
    },
    pl: {
        chooseScene: 'Scenę należy wybrać w ustawieniach',
        notScene: 'To nie jest scena adaptera scen',
        scene: 'Scena',
        uncertain: 'nieokreślony',
        disabled: 'Wyłączone',
        activate: 'Aktywuj',
        deactivate: 'Dezaktywuj',
        confirmActivate: 'Czy na pewno aktywować tę scenę?',
        confirmDeactivate: 'Czy na pewno dezaktywować tę scenę?',
        pin: 'PIN',
        wrongPin: 'Błędny PIN',
    },
    uk: {
        chooseScene: 'Сцену потрібно вибрати в налаштуваннях',
        notScene: 'Не є сценою адаптера сцен',
        scene: 'Сцена',
        uncertain: 'невизначено',
        disabled: 'Вимкнено',
        activate: 'Активувати',
        deactivate: 'Деактивувати',
        confirmActivate: 'Активувати цю сцену?',
        confirmDeactivate: 'Деактивувати цю сцену?',
        pin: 'PIN-код',
        wrongPin: 'Неправильний PIN-код',
    },
    'zh-cn': {
        chooseScene: '请在设置中选择场景',
        notScene: '不是场景适配器的场景',
        scene: '场景',
        uncertain: '不确定',
        disabled: '已禁用',
        activate: '激活',
        deactivate: '停用',
        confirmActivate: '确定要激活此场景吗？',
        confirmDeactivate: '确定要停用此场景吗？',
        pin: 'PIN',
        wrongPin: 'PIN 错误',
    },
};

/**
 * A word in the language of the system, English if there is none in it
 *
 * @param lang the language of the ioBroker system
 * @param key the word
 */
export function getWord(lang: string, key: WordKey): string {
    return WORDS[lang]?.[key] || EN[key];
}

/**
 * How long ago something happened, in words of the language: `5 minutes ago`, `vor 5 Minuten`
 *
 * @param lang the language of the ioBroker system
 * @param ts when it happened, in ms
 * @param now the current time, in ms
 */
export function formatAgo(lang: string, ts: number, now: number): string {
    const seconds = Math.max(0, Math.round((now - ts) / 1000));
    let format: Intl.RelativeTimeFormat;
    try {
        format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    } catch {
        format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    }
    if (seconds < 60) {
        return format.format(0, 'second');
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
        return format.format(-minutes, 'minute');
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
        return format.format(-hours, 'hour');
    }
    return format.format(-Math.floor(hours / 24), 'day');
}
