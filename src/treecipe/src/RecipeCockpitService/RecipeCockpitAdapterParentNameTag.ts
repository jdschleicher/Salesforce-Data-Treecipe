import { PersonNameObjects } from '../ObjectInfoWrapper/PersonNameObjects';

/*
    "Tag with parent name" on Generate new records (#820): each new record's Name starts with the
    Name of the loaded top parent it sits under -- the record of the load's parent object its
    lookups lead up to -- so records generated under several Accounts can be told apart. The host
    adds the tag after the backend has run, so neither backend, nor the recipe, ever sees it.

    The parent's Name is org text: it is type-checked, its line breaks and control characters are
    turned into spaces, and it is only ever placed in a record value. Imports nothing but
    PersonNameObjects, which imports nothing.
*/

export const RECIPE_COCKPIT_PARENT_NAME_TAG_SEPARATOR = ' – ';
// A STANDARD Name WITH NO <length> IN THE PROJECT: 80 IS A CUSTOM OBJECT'S AND THE SHORTEST OF THE STANDARD ONES, SO A TAG NEVER OVERFLOWS
export const RECIPE_COCKPIT_PARENT_NAME_DEFAULT_LENGTH = 80;
export const RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME = 'Name';

// WHAT THE TAG READS OF AN OBJECT'S Name COLUMN: THE LOAD'S COLUMN PLAN, WHOSE LOCK SAYS READ ONLY OR AUTO NUMBER (#685)
export interface IParentNameTagColumnPlan {
    fieldApiName: string;
    lockReason?: string;
    typing?: { fieldViewModel: { fieldTypeWithSize: string } };
}

export type ParentNameTagPlan = { isTagged: true; nameLength: number } | { isTagged: false; reason: string };

interface ITagRule {
    name: string;
    findReason: (objectApiName: string, namePlan: IParentNameTagColumnPlan | undefined) => string | undefined;
}

// AN OBJECT IS TAGGED ONLY WHEN NO RULE BELOW REFUSES IT, IN THIS ORDER; EACH REASON IS WHAT THE CONFIRMATION SAYS
const TAG_RULES: readonly ITagRule[] = [
    {
        name: 'personName',
        findReason: objectApiName => PersonNameObjects.includes(objectApiName) ? 'its Name is read only, made from FirstName and LastName' : undefined
    },
    {
        name: 'noNameField',
        findReason: (_objectApiName, namePlan) => namePlan === undefined ? 'the recipe has no Name field for it' : undefined
    },
    {
        name: 'lockedName',
        findReason: (_objectApiName, namePlan) => namePlan?.lockReason !== undefined ? `its Name cannot be set: ${namePlan.lockReason}` : undefined
    },
    {
        name: 'untypedName',
        findReason: (_objectApiName, namePlan) => namePlan?.typing === undefined ? 'its Name cannot be set' : undefined
    }
];

export class RecipeCockpitAdapterParentNameTag {

    /*
        An object's Name column as the tag reads it, planned by the caller as #809 plans a required
        field: every lock of the record table but "read from the recipe file", since Account.Name and
        most standard Names have no file in a project. None when the recipe writes no Name.
    */
    static listNameColumnPlans<ColumnPlan>(recipe: { objects: readonly { objectApiName: string; fields: readonly { fieldApiName: string }[] }[] },
                                           objectApiName: string,
                                           planColumns: (fieldApiNames: readonly string[]) => ColumnPlan[]): ColumnPlan[] {
        const recipeObject = recipe.objects.find(candidateObject => candidateObject.objectApiName === objectApiName);
        return recipeObject?.fields.some(field => field.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME) ? planColumns([RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME]) : [];
    }

    static planObject(objectApiName: string, columnPlans: readonly IParentNameTagColumnPlan[]): ParentNameTagPlan {

        const namePlan = columnPlans.find(columnPlan => columnPlan.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME);
        for ( const tagRule of TAG_RULES ) {
            const reason = tagRule.findReason(objectApiName, namePlan);
            if ( reason !== undefined ) {
                return { isTagged: false, reason: reason };
            }
        }

        return { isTagged: true, nameLength: this.readNameLength(namePlan?.typing?.fieldViewModel.fieldTypeWithSize) };

    }

    // "Text(120)" GIVES 120; A Name WHOSE SIZE THE PROJECT DOES NOT SAY GETS THE DEFAULT
    private static readNameLength(fieldTypeWithSize: string | undefined): number {
        const sizeMatch = /\((\d{1,5})\)$/.exec(fieldTypeWithSize ?? '');
        const nameLength = sizeMatch ? Number(sizeMatch[1]) : 0;
        return nameLength > 0 ? nameLength : RECIPE_COCKPIT_PARENT_NAME_DEFAULT_LENGTH;
    }

    /*
        Each loaded record's top parent Name, by the record's Id (Salesforce Ids are unique across
        objects). The root object's records give their own Name; every other loaded object takes its
        parent's through the lookup the load narrowed it by. A record whose way up is broken, or whose
        top parent's Name the load did not read, is left out, so its new records go untagged.
    */
    static indexTopParentNames(loadedTree: {
        rootObjectApiName: string;
        recordsByObjectApiName: ReadonlyMap<string, readonly Record<string, unknown>[]>;
        findNarrowingLookup: (objectApiName: string) => { fieldApiName: string; parentObjectApiName: string } | undefined;
        readLinkedRecordId: (record: Record<string, unknown>, fieldApiName: string) => string | undefined;
    }): Map<string, string> {

        const topParentNamesByRecordId = new Map<string, string>();
        const resolvedObjectApiNames = new Set<string>([loadedTree.rootObjectApiName]);

        ( loadedTree.recordsByObjectApiName.get(loadedTree.rootObjectApiName) ?? [] ).forEach(rootRecord => {
            const rootRecordId = loadedTree.readLinkedRecordId(rootRecord, 'Id');
            const rootName = this.readParentName(rootRecord);
            if ( rootRecordId !== undefined && rootName !== undefined ) {
                topParentNamesByRecordId.set(rootRecordId, rootName);
            }
        });

        // PARENTS BEFORE CHILDREN: EACH PASS RESOLVES THE OBJECTS WHOSE NARROWING PARENT IS DONE, SO A TREE OF N LEVELS TAKES N PASSES
        let isResolving = true;
        while ( isResolving ) {
            isResolving = false;
            loadedTree.recordsByObjectApiName.forEach((records, objectApiName) => {
                const narrowingLookup = resolvedObjectApiNames.has(objectApiName) ? undefined : loadedTree.findNarrowingLookup(objectApiName);
                if ( !narrowingLookup || !resolvedObjectApiNames.has(narrowingLookup.parentObjectApiName) ) {
                    return;
                }
                records.forEach(record => {
                    const recordId = loadedTree.readLinkedRecordId(record, 'Id');
                    const parentRecordId = loadedTree.readLinkedRecordId(record, narrowingLookup.fieldApiName);
                    const topParentName = parentRecordId === undefined ? undefined : topParentNamesByRecordId.get(parentRecordId);
                    if ( recordId !== undefined && topParentName !== undefined ) {
                        topParentNamesByRecordId.set(recordId, topParentName);
                    }
                });
                resolvedObjectApiNames.add(objectApiName);
                isResolving = true;
            });
        }

        return topParentNamesByRecordId;

    }

    // HOW MANY OF THE ROOT'S LOADED RECORDS HAVE NO Name THE TAG CAN USE, WHICH THE CONFIRMATION SAYS
    static countRootRecordsWithoutName(rootRecords: readonly Record<string, unknown>[]): number {
        return rootRecords.filter(rootRecord => this.readParentName(rootRecord) === undefined).length;
    }

    // THE ORG ANSWERS WITH ITS OWN CASING; A NAME IS ONE LINE OF TEXT, NEVER A CONTROL CHARACTER, LINE OR PARAGRAPH SEPARATOR,
    // OR A BIDI CONTROL THAT WOULD REORDER THE GENERATED TEXT AFTER IT
    private static readParentName(record: Record<string, unknown>): string | undefined {
        const nameKey = Object.keys(record).find(recordKey => recordKey.toLowerCase() === 'name');
        const nameValue = nameKey === undefined ? undefined : record[nameKey];
        if ( typeof nameValue !== 'string' ) {
            return undefined;
        }
        const oneLineName = nameValue.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim();
        return oneLineName === '' ? undefined : oneLineName;
    }

    // "Acme Corp – Quote 000123", OR THE TAG ALONE WHEN THE RECORD HAS NO Name OF ITS OWN; CUT TO THE FIELD'S LENGTH WITHOUT SPLITTING A SURROGATE PAIR
    static composeTaggedName(topParentName: string, generatedName: unknown, nameLength: number): string {
        const generatedText = typeof generatedName === 'string' || typeof generatedName === 'number' ? String(generatedName).trim() : '';
        const taggedName = generatedText === '' ? topParentName : `${topParentName}${RECIPE_COCKPIT_PARENT_NAME_TAG_SEPARATOR}${generatedText}`;
        if ( taggedName.length <= nameLength ) {
            return taggedName;
        }
        const cutName = taggedName.slice(0, nameLength);
        const lastCharCode = cutName.charCodeAt(cutName.length - 1);
        return lastCharCode >= 0xd800 && lastCharCode <= 0xdbff ? cutName.slice(0, -1) : cutName;
    }

}
