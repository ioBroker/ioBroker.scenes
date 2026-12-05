import type { SceneMember } from '../types';

/**
 * Calculate the delays of the scene members (inclusive the stacked delays) and the order, in which they are processed.
 *
 * If `reverse` is set (option "Reverse order on FALSE"), the delays are mirrored: the member with the largest delay
 * is written first, and the members without a delay are written last. The gaps between the members stay the same.
 * The members without a delay are processed in reverse order.
 *
 * @param members members of the scene
 * @param reverse mirror the delays and reverse the order
 * @param isWritten returns false for the members, that are not written. They are ignored for the largest delay
 * @returns delay in ms for every member index and the member indexes in the order of processing
 */
export function getMembersSchedule(
    members: SceneMember[],
    reverse?: boolean,
    isWritten?: (member: SceneMember) => boolean,
): { delays: number[]; order: number[] } {
    const delays: number[] = [];
    let stackedDelay = 0;
    let stacked = false;
    for (const member of members) {
        delays.push(stackedDelay + (member.delay || 0));
        if (member.stackNextDelays) {
            stacked = true;
        }
        if (stacked) {
            stackedDelay += member.delay || 0;
        }
    }

    const order = delays.map((_delay, i) => i);
    if (!reverse) {
        return { delays, order };
    }

    let maxDelay = 0;
    members.forEach((member, i) => {
        if ((!isWritten || isWritten(member)) && delays[i] > maxDelay) {
            maxDelay = delays[i];
        }
    });

    return {
        delays: delays.map(delay => Math.max(maxDelay - delay, 0)),
        order: [...order.filter(i => delays[i]), ...order.filter(i => !delays[i]).reverse()],
    };
}
