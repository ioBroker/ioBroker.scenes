import type { ToleranceMode } from '../types';

/**
 * Convert the strings "true" and "false" (in any case) into booleans.
 * Scene states are of type "mixed", so a member, that controls another scene, can have "TRUE" or "FALSE" as desired value,
 * but the scene state itself is acknowledged with a boolean.
 *
 * @param value value to convert
 */
export function normalizeBoolean(value: ioBroker.StateValue | undefined): ioBroker.StateValue | undefined {
    if (typeof value === 'string') {
        const lower = value.trim().toLowerCase();
        if (lower === 'true') {
            return true;
        }
        if (lower === 'false') {
            return false;
        }
    }
    return value;
}

/**
 * Check if the actual value of a scene member has its desired value.
 * With a tolerance the values are compared as numbers, and the direction of the tolerance is taken into account (#334):
 * - `both` (default): the actual value may differ from the desired value in both directions
 * - `above`: the actual value may be only greater than the desired value (e.g. a blind at 100 % is OK for "80 %")
 * - `below`: the actual value may be only less than the desired value
 *
 * Without a tolerance the values must be equal ("TRUE" and true are equal, as are 1 and "1").
 *
 * @param desired desired value of the member
 * @param actual actual value of the member
 * @param tolerance allowed difference between the values (absolute value, not percent)
 * @param mode direction of the tolerance, default: both
 */
export function isValueReached(
    desired: ioBroker.StateValue | undefined,
    actual: ioBroker.StateValue | undefined,
    tolerance?: number | null,
    mode?: ToleranceMode,
): boolean {
    if (tolerance) {
        const allowed = Math.abs(tolerance);
        const diff = (parseFloat(actual as string) || 0) - (parseFloat(desired as string) || 0);
        if (mode === 'above') {
            return diff >= 0 && diff <= allowed;
        }
        if (mode === 'below') {
            return diff <= 0 && -diff <= allowed;
        }
        return Math.abs(diff) <= allowed;
    }
    return normalizeBoolean(desired) == normalizeBoolean(actual);
}
