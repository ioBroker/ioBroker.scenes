/**
 * A link to a scene, e.g. from the tab "Usage" of an object in admin: `#tab-scenes/<scene id>` in the address of
 * admin (the scenes tab runs in its iframe), or `#<scene id>` in the address of the scenes tab itself.
 */

/** The admin tab of the scenes: `tab-scenes` (`common.adminTab.singleton`), `tab-scenes-<instance>` without it */
const TAB = /^tab-scenes(-\d+)?$/;

/** The window whose address holds the link: admin around the scenes tab, or the scenes tab itself */
function linkWindow(): Window {
    try {
        // the parent is admin of the same origin; reading its address throws if it is not
        if (window.parent && window.parent !== window && window.parent.location.hash !== undefined) {
            return window.parent;
        }
    } catch {
        // another origin
    }
    return window;
}

/** The parts of the address after `#`, decoded */
function hashParts(win: Window): string[] {
    return win.location.hash
        .replace(/^#/, '')
        .split('/')
        .map(part => {
            try {
                return decodeURIComponent(part);
            } catch {
                return part;
            }
        });
}

/** Reads the ID of the linked scene from the address, null if there is none */
export function readSceneLink(): string | null {
    const win = linkWindow();
    const parts = hashParts(win);
    // #tab-scenes/<id> in admin, #<id> in the scenes tab itself
    const id = win === window ? parts[0] : TAB.test(parts[0]) ? parts[1] : '';
    return id?.startsWith('scene.') ? id : null;
}

/** Removes the link from the address, so a reload does not open the scene again */
export function clearSceneLink(): void {
    const win = linkWindow();
    try {
        const hash = win === window ? '' : `#${hashParts(win)[0]}`;
        // replaceState fires no "hashchange": admin stays where it is
        win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}${hash}`);
    } catch {
        // not allowed: the link stays
    }
}

/**
 * Calls the handler when the address gets a new link (admin keeps its tab, the user follows another link)
 *
 * @param handler called with the ID of the linked scene
 * @returns the function that stops listening
 */
export function onSceneLink(handler: (sceneId: string) => void): () => void {
    const win = linkWindow();
    const listener = (): void => {
        const sceneId = readSceneLink();
        if (sceneId) {
            handler(sceneId);
        }
    };
    win.addEventListener('hashchange', listener);
    return () => win.removeEventListener('hashchange', listener);
}
