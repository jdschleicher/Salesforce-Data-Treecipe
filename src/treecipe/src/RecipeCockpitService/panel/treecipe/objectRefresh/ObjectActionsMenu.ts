import { createActionsMenuButton } from '../../../../CockpitKit/panel/CockpitGlyphPanel';
import { OBJECT_REFRESH_MODES, OBJECT_REFRESH_MODE_LABELS, RECIPE_COCKPIT_OBJECT_ACTIONS_LABEL, RECIPE_COCKPIT_OBJECT_ACTIONS_MENU_HINT } from '../../../RecipeCockpitObjectRefreshConstants';
import { navigationState } from '../navigation/NavigationState';
import type { IReferenceMenuOwner } from '../navigation/NavigationTypes';
import { closeNicknameMenu, openReferenceMenu } from '../navigation/Nicknames';
import { openObjectRefreshFrom } from './ObjectRefreshDialog';

/*
    The cog at the end of an object row (#806) and the menu it opens: one entry per way of getting
    the object's metadata from an org. The menu is the row's own references list (one open at a
    time, arrow keys, Escape, a click elsewhere closes it), built on the click and never per draw.
    A chosen entry closes the menu and opens the dialog in that mode, with the cog as its opener.
*/
export function buildObjectActionsButton(treeKey: string, object: { objectApiName: string; nickname?: string }, objectHeaderElement: HTMLElement): HTMLButtonElement {

    const cogElement = createActionsMenuButton('treeObjectActions');
    const menuOwner: IReferenceMenuOwner = { nicknameMenuElement: null };
    const actionsLabel = RECIPE_COCKPIT_OBJECT_ACTIONS_LABEL + ' for ' + object.objectApiName + (object.nickname ? ' · ' + object.nickname : '');

    // THE NAME SAYS WHICH ROW, SINCE EVERY OBJECT ROW HAS A COG
    cogElement.setAttribute('aria-label', actionsLabel);
    cogElement.setAttribute('title', actionsLabel + ': ' + OBJECT_REFRESH_MODES.map(function (mode) { return OBJECT_REFRESH_MODE_LABELS[mode]; }).join(', or '));
    cogElement.setAttribute('aria-haspopup', 'menu');
    cogElement.setAttribute('aria-expanded', 'false');

    cogElement.addEventListener('click', function () {

        if (navigationState.openNicknameMenu && navigationState.openNicknameMenu.menuOwner === menuOwner) {
            closeNicknameMenu(true);
            return;
        }

        openReferenceMenu(menuOwner, objectHeaderElement, function () { return cogElement; }, RECIPE_COCKPIT_OBJECT_ACTIONS_MENU_HINT, 'action', OBJECT_REFRESH_MODES.map(function (mode) {
            return {
                label: OBJECT_REFRESH_MODE_LABELS[mode],
                choose: function () {
                    closeNicknameMenu(false);
                    openObjectRefreshFrom(cogElement, treeKey, object, mode);
                }
            };
        }));

    });

    return cogElement;

}
