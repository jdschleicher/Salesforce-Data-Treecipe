/*
    What the Customize modal starts with when it is opened from a branch of the Branches tab
    (#768), read from the host's answer as untrusted. The host worked the removal out from the
    drawn card and the reader's marks; here only names the modal lists are kept, since those are
    the only ones a row can show and ↺ can restore. Imports nothing.
*/

// WHAT THE HOST POSTS AS branchStart (IRecipeCockpitBranchCustomizeStart)
export interface IPostedBranchStart {
    removedObjectApiNames?: unknown;
    noRecordObjectApiNames?: unknown;
    noRecordOrgLabel?: unknown;
}

export interface ICustomTreecipeBranchStart {
    removedObjects: Set<string>;
    // KEPT OBJECTS THE COUNT HELD FOR THE SELECTED ORG FOUND EMPTY, AND THE ORG; NONE WITHOUT A COUNT
    noRecordObjects: Set<string>;
    noRecordOrgLabel: string;
}

const NO_RECORD_ORG_LABEL_MAX_LENGTH = 200;

export function readBranchStart(postedBranchStart: unknown, listedObjectApiNames: readonly string[]): ICustomTreecipeBranchStart {

    const posted: IPostedBranchStart = postedBranchStart && typeof postedBranchStart === 'object' ? postedBranchStart : {};
    const readListedNames = function (postedNames: unknown): Set<string> {
        const names = Array.isArray(postedNames) ? postedNames : [];
        return new Set(listedObjectApiNames.filter(function (objectApiName) { return names.indexOf(objectApiName) !== -1; }));
    };
    const noRecordOrgLabel = typeof posted.noRecordOrgLabel === 'string' ? posted.noRecordOrgLabel.slice(0, NO_RECORD_ORG_LABEL_MAX_LENGTH) : '';

    return {
        removedObjects: readListedNames(posted.removedObjectApiNames),
        noRecordObjects: noRecordOrgLabel ? readListedNames(posted.noRecordObjectApiNames) : new Set<string>(),
        noRecordOrgLabel: noRecordOrgLabel
    };

}
