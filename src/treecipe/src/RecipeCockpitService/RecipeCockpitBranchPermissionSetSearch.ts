import * as vscode from 'vscode';

import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import {
    IPermissionSetCandidate,
    PERMISSION_SET_NOTIFICATION_SKIPS_SHOWN,
    RecipeCockpitPermissionSetAssign
} from './RecipeCockpitPermissionSetAssign';
// TYPES ONLY: THE BRANCHES HOST CALLS THIS RUN, AND A RUN NEVER LOADS THE HUB'S CODE
import type { RecipeCockpitService } from './RecipeCockpitService';
import { RecipeCockpitTroubleshootingHost } from './RecipeCockpitTroubleshootingHost';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';
import type { IRecipeCockpitFieldViewModel } from './RecipeCockpitViewModel';

/*
    "Find permission set…" on a Branches tab count the org refused to read (#798): the run. It
    searches this project's own permission set source -- through RecipeCockpitPermissionSetAssign's
    discovery, so the same strict package directories, files inside the workspace only and api-name
    names -- for the sets that grant Read on the object and on the lookups the count follows to
    reach it, and says what it found in ONE notification. That notification's buttons hand the
    reader to the flows that already exist, through the hub's router: "Assign permission sets to
    me…" (#274) with the sets found already ticked, or "Generate permission set…" (#306) when none
    is found. Nothing is assigned or written here, and nothing counts again on its own.
*/

export const RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL = 'Assign to me…';

export const RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL = 'Generate permission set…';

export type IRecipeCockpitHubForBranchPermissionSetSearch = Readonly<Pick<typeof RecipeCockpitService,
    'recipeCockpitPanel' |
    'recipeCockpitPanelState' |
    'routePanelMessage' |
    'runPanelAction'>>;

// THE ORG THE REFUSED COUNT WAS READ FROM, AND WHETHER IT HAS ANSWERED THAT IT IS A SANDBOX: ASSIGNING IS OFFERED ONLY THERE
export interface IBranchPermissionSetCountedOrg {
    orgUsername: string;
    orgLabel: string;
    isSandbox: boolean | undefined;
}

// WHAT THE ONE NOTIFICATION SAYS, AND THE BUTTON IT OFFERS, IF ANY
export interface IBranchPermissionSetOutcome {
    severity: 'information' | 'warning';
    notificationText: string;
    actionLabel?: typeof RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL | typeof RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL;
    grantingPermissionSetNames: string[];
}

export class RecipeCockpitBranchPermissionSetSearch {

    private static isSearchInFlight = false;

    // ONE SEARCH PER WINDOW: A SECOND CLICK WHILE ONE READS THE PROJECT IS LET GO
    static async searchFromPanel(hub: IRecipeCockpitHubForBranchPermissionSetSearch, cockpitPanel: vscode.WebviewPanel, treeKey: string,
                                    objectApiName: string, followedLookupFieldApiNames: readonly string[], hiddenFieldApiName: string | undefined,
                                    countedOrg: IBranchPermissionSetCountedOrg) {

        if ( this.isSearchInFlight ) {
            return;
        }

        this.isSearchInFlight = true;

        try {
            await this.performSearch(hub, cockpitPanel, treeKey, objectApiName, followedLookupFieldApiNames, hiddenFieldApiName, countedOrg);
        } finally {
            this.isSearchInFlight = false;
        }

    }

    private static async performSearch(hub: IRecipeCockpitHubForBranchPermissionSetSearch, cockpitPanel: vscode.WebviewPanel, treeKey: string,
                                        objectApiName: string, followedLookupFieldApiNames: readonly string[], hiddenFieldApiName: string | undefined,
                                    countedOrg: IBranchPermissionSetCountedOrg) {

        const panelState = hub.recipeCockpitPanelState;
        const workspaceRoot = panelState.workspaceRoot;

        let packageDirectoryPaths: string[];
        try {
            packageDirectoryPaths = SfdxProjectService.resolveDeployablePackageDirectoryPaths(workspaceRoot);
        } catch (projectError) {
            vscode.window.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                `No permission set was searched for ${objectApiName}: ${RecipeCockpitUntrustedValue.describeThrown(projectError)}`));
            return;
        }

        const objectFields = panelState.recipeDataMessage?.recipe.objects.find(recipeObject => recipeObject.objectApiName === objectApiName)?.fields ?? [];
        // THE ORG NAMED THE FIELD IT HIDES: READ ON THAT ONE IS WHAT THE COUNT LACKS
        const lookupFieldApiNames = hiddenFieldApiName !== undefined ? [hiddenFieldApiName] : this.listLookupsNeedingRead(followedLookupFieldApiNames, objectFields);
        const discovery = await RecipeCockpitPermissionSetAssign.discoverPermissionSets([objectApiName], workspaceRoot, packageDirectoryPaths);
        const outcome = this.buildOutcome(
            objectApiName,
            lookupFieldApiNames,
            this.listGrantingPermissionSets(discovery.permissionSets, objectApiName, lookupFieldApiNames),
            [...discovery.unparseableFilePaths, ...discovery.notApiNameFilePaths],
            countedOrg,
            hiddenFieldApiName
        );

        this.showOutcome(hub, cockpitPanel, treeKey, outcome, countedOrg);

    }

    /*
        The followed lookups a permission set must grant Read on. A Master-Detail field and a
        required field are always readable to whoever reads the object, and a permission set
        cannot name them in fieldPermissions, so asking for them would rule out every set.
    */
    static listLookupsNeedingRead(followedLookupFieldApiNames: readonly string[], objectFields: readonly Pick<IRecipeCockpitFieldViewModel, 'fieldApiName' | 'fieldType' | 'requiredBy'>[]): string[] {

        return [...new Set(followedLookupFieldApiNames)].filter(fieldApiName => {
            const objectField = objectFields.find(candidateField => candidateField.fieldApiName.toLowerCase() === fieldApiName.toLowerCase());
            return !objectField || ( objectField.fieldType !== 'MasterDetail' && objectField.requiredBy === undefined );
        });

    }

    // THE SETS WHOSE OWN XML SAYS allowRead ON THE OBJECT AND readable ON EVERY LOOKUP, MATCHED CASE-INSENSITIVELY AS SALESFORCE READS NAMES
    static listGrantingPermissionSets(permissionSets: readonly IPermissionSetCandidate[], objectApiName: string, lookupFieldApiNames: readonly string[]): IPermissionSetCandidate[] {

        const lowerObjectApiName = objectApiName.toLowerCase();

        return permissionSets.filter(permissionSet => {
            const grantedReads = permissionSet.grantedReads;
            const lowerReadableObjects = new Set(( grantedReads?.readableObjectApiNames ?? [] ).map(readableName => readableName.toLowerCase()));
            const lowerReadableFields = new Set(( grantedReads?.readableFieldApiNames ?? [] ).map(readableName => readableName.toLowerCase()));
            return lowerReadableObjects.has(lowerObjectApiName)
                && lookupFieldApiNames.every(fieldApiName => lowerReadableFields.has(`${lowerObjectApiName}.${fieldApiName.toLowerCase()}`));
        });

    }

    static buildOutcome(objectApiName: string, lookupFieldApiNames: readonly string[], grantingPermissionSets: readonly IPermissionSetCandidate[],
                        skippedFilePaths: readonly string[], countedOrg: IBranchPermissionSetCountedOrg, hiddenFieldApiName?: string): IBranchPermissionSetOutcome {

        const readText = hiddenFieldApiName !== undefined ? `Read on ${objectApiName}.${hiddenFieldApiName}` : `Read on ${objectApiName}${lookupFieldApiNames.length > 0 ? ` and ${lookupFieldApiNames.length === 1 ? 'its lookup' : 'its lookups'} ${lookupFieldApiNames.join(', ')}` : ''}`;
        const shownSkips = skippedFilePaths.slice(0, PERMISSION_SET_NOTIFICATION_SKIPS_SHOWN);
        const hiddenSkipCount = skippedFilePaths.length - shownSkips.length;
        const skippedText = skippedFilePaths.length > 0
            ? ` Skipped ${skippedFilePaths.length} permission set ${skippedFilePaths.length === 1 ? 'file' : 'files'} that could not be read as a permission set with an api name: ${shownSkips.join(', ')}${hiddenSkipCount > 0 ? ` and ${hiddenSkipCount} more` : ''}.`
            : '';
        const grantingPermissionSetNames = grantingPermissionSets.map(permissionSet => permissionSet.name);

        if ( grantingPermissionSetNames.length === 0 ) {
            return {
                severity: 'warning',
                notificationText: `No permission set in this project grants ${readText}. ${RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL} writes one for this tree.${skippedText}`,
                actionLabel: RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL,
                grantingPermissionSetNames: []
            };
        }

        const isOne = grantingPermissionSetNames.length === 1;
        const foundText = `${readText} is granted by ${isOne ? 'the permission set' : 'the permission sets'} ${grantingPermissionSetNames.join(', ')}.`;

        if ( countedOrg.isSandbox !== true ) {
            const whyText = countedOrg.isSandbox === false ? 'it is production' : 'it has not answered that it is a sandbox';
            return {
                severity: 'information',
                notificationText: `${foundText} Assigning is not offered in ${countedOrg.orgLabel}: ${whyText}. Permission sets are assigned only in a sandbox or scratch org.${skippedText}`,
                grantingPermissionSetNames: grantingPermissionSetNames
            };
        }

        return {
            severity: 'information',
            notificationText: `${foundText} ${RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL} opens the assignment with ${isOne ? 'it' : 'them'} ticked; count again once ${isOne ? 'it is' : 'they are'} assigned.${skippedText}`,
            actionLabel: RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL,
            grantingPermissionSetNames: grantingPermissionSetNames
        };

    }

    // NOT AWAITED: THE BUTTON ACTS WHENEVER THE READER CLICKS, AND ONLY ON THE PANEL THE SEARCH STARTED FROM
    private static showOutcome(hub: IRecipeCockpitHubForBranchPermissionSetSearch, cockpitPanel: vscode.WebviewPanel, treeKey: string, outcome: IBranchPermissionSetOutcome,
                                countedOrg: IBranchPermissionSetCountedOrg) {

        const showMessage = outcome.severity === 'information' ? vscode.window.showInformationMessage : vscode.window.showWarningMessage;
        const notificationText = RecipeYamlScalar.escapeForNotification(outcome.notificationText);

        Promise.resolve(outcome.actionLabel ? showMessage(notificationText, outcome.actionLabel) : showMessage(notificationText))
            .then(async chosenAction => {

                if ( !chosenAction || chosenAction !== outcome.actionLabel || hub.recipeCockpitPanel !== cockpitPanel ) {
                    return;
                }

                await this.handOff(hub, cockpitPanel, treeKey, outcome, countedOrg);

            })
            .catch(() => undefined);

    }

    // THROUGH THE HUB'S ROUTER, AS IF THE READER HAD CLICKED THE TROUBLESHOOTING TAB'S BUTTON: ITS GUARDS, ITS CONFIRMATION AND ITS SANDBOX RULE ALL STAND
    static async handOff(hub: IRecipeCockpitHubForBranchPermissionSetSearch, cockpitPanel: vscode.WebviewPanel, treeKey: string, outcome: IBranchPermissionSetOutcome,
                            countedOrg: IBranchPermissionSetCountedOrg) {

        // ASSIGN WAS OFFERED FOR THE ORG COUNTED: ANOTHER ORG SELECTED SINCE COULD LACK THE SETS, OR NOT BE A SANDBOX
        const selectedOrgUsername = hub.recipeCockpitPanelState.dataOrgSelection?.orgDetail?.username;
        if ( outcome.actionLabel === RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL && selectedOrgUsername !== countedOrg.orgUsername ) {
            vscode.window.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                `Nothing was assigned: Target Org Manager no longer has ${countedOrg.orgLabel} selected, the org the records were counted in. Select it again and press Find permission set…, or count in the org now selected.`));
            return;
        }

        const handOffAction = RecipeCockpitTroubleshootingHost.routePermissionSetHandOff(
            (panelMessage, panelState) => hub.routePanelMessage(panelMessage, panelState),
            hub.recipeCockpitPanelState,
            treeKey,
            outcome.actionLabel === RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL
                ? { kind: 'generate' }
                : { kind: 'assign', preselectedPermissionSetNames: outcome.grantingPermissionSetNames }
        );

        if ( handOffAction ) {
            await hub.runPanelAction(cockpitPanel, handOffAction);
        }

    }

}
