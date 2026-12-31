export type SceneTrigger = {
    enabled?: boolean;
    cron?: string | null;
    trigger: {
        value?: null | string | number | boolean;
        id?: string;
        condition?: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'update';
        /**
         * Activate the scene only if the value of the trigger state was really changed.
         * Every write with the same value is ignored then. Default: true.
         * Has no effect for the "update" condition.
         */
        onlyOnChange?: boolean;
        /**
         * Only for the trigger of TRUE: switch the scene to the opposite of its current value (TRUE <-> FALSE)
         * instead of activating it. Needs "Set value if false" (onFalse.enabled). Default: false
         */
        toggle?: boolean;
    };
    astro?: string | null;
};

/** Direction of the tolerance: both (default), only above or only below the desired value */
export type ToleranceMode = 'both' | 'above' | 'below';

interface SceneEnumsValue {
    funcs: string[];
    rooms: string[];
    others: string[];
    exclude: string[];
    type: 'boolean' | 'number' | 'string';
    delay: number | null | string;
    /** Regular expression (case-insensitive) for the name or ID of the enum members. Only matching members are used */
    filter?: string;
}

export type SceneMember = {
    setIfFalse?: boolean | string | null | number;
    setIfTrue?: boolean | string | null | number;
    id?: string;
    setIfFalseTolerance?: number | null;
    setIfTrueTolerance?: number | null;
    /** Direction of the tolerance by FALSE: both (default), only above or only below the desired value */
    setIfFalseToleranceMode?: ToleranceMode;
    /** Direction of the tolerance by TRUE: both (default), only above or only below the desired value */
    setIfTrueToleranceMode?: ToleranceMode;
    stopAllDelays?: boolean;
    enums?: SceneEnumsValue;
    desc?: string | null;
    disabled?: boolean;
    delay?: number;
    ackTrue?: boolean;
    stackNextDelays?: boolean;
    doNotOverwrite?: boolean;
};

export type SceneConfig = {
    onTrue: SceneTrigger;
    onFalse: SceneTrigger & {
        /** Mirror the delays and reverse the order of the members, when the scene is set to FALSE. Default: false */
        reverseOrder?: boolean;
    };
    easy: boolean;
    burstInterval?: number;
    members: SceneMember[];
    virtualGroup?: boolean;
    aggregation?: 'uncertain' | 'any' | 'avg' | 'min' | 'max' | 'sum';
    /** Disable the scene automatically if it was activated too often in a short time (loop detection). Default: true */
    loopProtection?: boolean;
    /** How many activations are allowed within `loopProtectionInterval`. Default: 10 */
    loopProtectionCount?: number;
    /** Length of the time window for the loop protection in ms. Default: 10000 */
    loopProtectionInterval?: number;
    /**
     * Written by the adapter when the loop protection switched the scene off, removed when the scene is enabled again:
     * the system health of admin reports the scene while it is disabled (`getHealth`)
     */
    disabledByLoop?: SceneLoopMarker;
};

/** Why the loop protection switched a scene off */
export type SceneLoopMarker = {
    /** When, in ms */
    ts: number;
    /** How often the scene was activated within `interval` */
    count: number;
    /** The time window in ms */
    interval: number;
};

export type SceneCommon = ioBroker.StateCommon & { engine: string; enabled: boolean };

export type SceneObject = Omit<ioBroker.StateObject, 'common'> & { common: SceneCommon; native: SceneConfig };
