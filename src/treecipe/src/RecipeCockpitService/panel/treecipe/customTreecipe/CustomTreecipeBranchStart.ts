/*
    What the Customize modal starts with when it is opened from a branch of the Branches tab
    (#768), read from the host's answer as untrusted. The host worked the removal out from the
    drawn card and the reader's marks; here only names the modal lists are kept, since those are
    the only ones a row can show and ↺ can restore. The same holds for the fields no counted
    record fills (#769), which start removed like a reader's ✕. Imports nothing.
*/

// WHAT THE HOST POSTS AS branchStart (IRecipeCockpitBranchCustomizeStart)
export interface IPostedBranchStart {
    removedObjectApiNames?: unknown;
    noRecordObjectApiNames?: unknown;
    noRecordOrgLabel?: unknown;
    removedFields?: unknown;
    emptyFieldOrgLabel?: unknown;
    sampledRecordCount?: unknown;
}

export interface ICustomTreecipeBranchStart {
    removedObjects: Set<string>;
    // KEPT OBJECTS THE COUNT HELD FOR THE SELECTED ORG FOUND EMPTY, AND THE ORG; NONE WITHOUT A COUNT
    noRecordObjects: Set<string>;
    noRecordOrgLabel: string;
    // FIELDS NO COUNTED RECORD FILLS (#769), BY OBJECT, AND THE ORG; NONE WITHOUT A FIELD COUNT
    removedFields: Map<string, Set<string>>;
    emptyFieldOrgLabel: string;
    // A START FROM LOADED RECORDS (#803) MADE FROM A LOAD THAT STOPPED AT ITS CAP: HOW MANY RECORDS IT READ; 0 OTHERWISE
    sampledRecordCount: number;
}

// AN OBJECT AS THE MODAL LISTS IT: ONLY ITS NAME AND THE FIELDS IT DRAWS A ROW FOR ARE READ HERE
export interface IBranchStartListedObject {
    objectApiName: string;
    fields: readonly { fieldApiName: string }[];
}

const NO_RECORD_ORG_LABEL_MAX_LENGTH = 200;

export function readBranchStart(postedBranchStart: unknown, listedObjects: readonly IBranchStartListedObject[]): ICustomTreecipeBranchStart {

    const posted: IPostedBranchStart = postedBranchStart && typeof postedBranchStart === 'object' ? postedBranchStart : {};
    const listedObjectApiNames = listedObjects.map(function (listedObject) { return listedObject.objectApiName; });
    const readListedNames = function (postedNames: unknown): Set<string> {
        const names = Array.isArray(postedNames) ? postedNames : [];
        return new Set(listedObjectApiNames.filter(function (objectApiName) { return names.indexOf(objectApiName) !== -1; }));
    };
    const noRecordOrgLabel = typeof posted.noRecordOrgLabel === 'string' ? posted.noRecordOrgLabel.slice(0, NO_RECORD_ORG_LABEL_MAX_LENGTH) : '';
    const emptyFieldOrgLabel = typeof posted.emptyFieldOrgLabel === 'string' ? posted.emptyFieldOrgLabel.slice(0, NO_RECORD_ORG_LABEL_MAX_LENGTH) : '';
    const removedObjects = readListedNames(posted.removedObjectApiNames);

    return {
        removedObjects: removedObjects,
        noRecordObjects: noRecordOrgLabel ? readListedNames(posted.noRecordObjectApiNames) : new Set<string>(),
        noRecordOrgLabel: noRecordOrgLabel,
        removedFields: emptyFieldOrgLabel ? readListedFields(posted.removedFields, listedObjects, removedObjects) : new Map<string, Set<string>>(),
        emptyFieldOrgLabel: emptyFieldOrgLabel,
        sampledRecordCount: typeof posted.sampledRecordCount === 'number' && Number.isSafeInteger(posted.sampledRecordCount) && posted.sampledRecordCount > 0 ? posted.sampledRecordCount : 0
    };

}

// A POSTED FIELD IS KEPT ONLY WHEN THE MODAL DRAWS ITS ROW ON AN OBJECT IT KEEPS; A Map, SO AN OBJECT NAMED __proto__ IS A KEY LIKE ANY OTHER
function readListedFields(postedFields: unknown, listedObjects: readonly IBranchStartListedObject[], removedObjects: ReadonlySet<string>): Map<string, Set<string>> {

    const removedFields = new Map<string, Set<string>>();

    ( Array.isArray(postedFields) ? postedFields : [] ).forEach(function (postedField: unknown) {
        const field = ( postedField && typeof postedField === 'object' ? postedField : {} ) as Record<string, unknown>;
        const listedObject = listedObjects.find(function (candidateObject) { return candidateObject.objectApiName === field.objectApiName; });
        if (!listedObject || removedObjects.has(listedObject.objectApiName)
                || !listedObject.fields.some(function (listedField) { return listedField.fieldApiName === field.fieldApiName; })) { return; }
        removedFields.set(listedObject.objectApiName, ( removedFields.get(listedObject.objectApiName) || new Set<string>() ).add(field.fieldApiName as string));
    });

    return removedFields;

}
