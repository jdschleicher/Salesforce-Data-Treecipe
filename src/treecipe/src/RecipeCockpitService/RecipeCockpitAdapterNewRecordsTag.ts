import { RecipeCockpitQuery } from './RecipeCockpitQuery';
import {
    ParentNameTagPlan,
    RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME,
    RecipeCockpitAdapterParentNameTag
} from './RecipeCockpitAdapterParentNameTag';
import type { IRecipeCockpitUpdaterColumnPlan } from './RecipeCockpitAdapterEdits';
import type { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';

/*
    "Tag with parent name" (#820) within a Generate new records run, single object or chain. The run
    file hands in how it plans and describes a field, so this file never loads it. The rules of the
    tag itself (which objects, the top parent walk, the cut to length) are RecipeCockpitAdapterParentNameTag.
*/

type HeldUpdaterRecords = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

interface IPlannedFieldName {
    fieldApiName: string;
}

// WHAT A RUN KNOWS OF THE TAG BEFORE ITS CONFIRMATION
export interface IAdapterNewRecordsTag {
    rootObjectApiName: string;
    plansByObjectApiName: Map<string, ParentNameTagPlan>;
    nameColumnPlansByObjectApiName: Map<string, readonly IRecipeCockpitUpdaterColumnPlan[]>;
    topParentNamesByRecordId: Map<string, string>;
    section: { title: string; count: number; lines: string[] };
}

export class RecipeCockpitAdapterNewRecordsTag {

    /*
        Planned before the confirmation: which objects of the run are tagged and why the others are
        not, each loaded record's top parent Name, and the section that says so. The tag itself is
        added to the records after the backend ran, so no backend sees it.
    */
    static planParentNameTag(heldRecords: HeldUpdaterRecords,
                             runObjects: Array<{ objectApiName: string; columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[] }>): IAdapterNewRecordsTag {

        const rootObjectApiName = heldRecords.parentObjectApiName;
        const rootRecords = heldRecords.recordsByObjectApiName.get(rootObjectApiName) ?? [];
        // A TREE OBJECT'S Name AS THE LOAD PLANNED IT FOR THE TAG; AN ORG-ONLY CHILD (#447) HAS ONLY ITS OWN COLUMNS
        const nameColumnPlansByObjectApiName = new Map(runObjects.map(runObject => [runObject.objectApiName,
            heldRecords.nameTagColumnPlansByObjectApiName.get(runObject.objectApiName) ?? runObject.columnPlans] as const));
        const plansByObjectApiName = new Map([...nameColumnPlansByObjectApiName].map(([objectApiName, nameColumnPlans]) => [objectApiName, RecipeCockpitAdapterParentNameTag.planObject(objectApiName, nameColumnPlans)] as const));
        const topParentNamesByRecordId = RecipeCockpitAdapterParentNameTag.indexTopParentNames({
            rootObjectApiName: rootObjectApiName,
            recordsByObjectApiName: heldRecords.recordsByObjectApiName,
            findNarrowingLookup: objectApiName => heldRecords.newRecordsTargetsByObjectApiName.get(objectApiName)?.parentLookups[0],
            readLinkedRecordId: (record, fieldApiName) => RecipeCockpitQuery.readLinkedRecordId(record, fieldApiName)
        });

        const taggedObjectApiNames = [...plansByObjectApiName].flatMap(([objectApiName, tagPlan]) => tagPlan.isTagged ? [objectApiName] : []);
        const rootRecordsWithoutNameCount = RecipeCockpitAdapterParentNameTag.countRootRecordsWithoutName(rootRecords);
        const lines = [
            `  Tagged: ${taggedObjectApiNames.length > 0 ? taggedObjectApiNames.join(', ') : 'none'} -- each Name starts with the Name of the loaded ${rootObjectApiName} record it sits under, cut to the Name's length`,
            ...[...plansByObjectApiName].flatMap(([objectApiName, tagPlan]) => 'reason' in tagPlan ? [`  Not tagged: ${objectApiName} -- ${tagPlan.reason}`] : []),
            ...( rootRecordsWithoutNameCount > 0
                ? [`  ${rootRecordsWithoutNameCount} of the ${rootRecords.length} loaded ${rootObjectApiName} records have no Name the load read: the records under them are not tagged`]
                : [] )
        ];

        return {
            rootObjectApiName: rootObjectApiName,
            plansByObjectApiName: plansByObjectApiName,
            nameColumnPlansByObjectApiName: nameColumnPlansByObjectApiName,
            topParentNamesByRecordId: topParentNamesByRecordId,
            section: { title: 'Tag with parent name', count: taggedObjectApiNames.length, lines: lines }
        };

    }

    // A TAGGED OBJECT WHOSE Name THE READER DID NOT TICK STILL GETS THE RECIPE'S OWN Name AFTER THE TAG, WHEN THE RECIPE HAS AN EXPRESSION FOR IT; ELSE THE TAG ALONE
    static planTaggedNameField<PlannedField extends IPlannedFieldName>(plannedFields: readonly PlannedField[], objectApiName: string, parentNameTag: IAdapterNewRecordsTag | undefined,
                                                                       planFieldFromItsPlan: (columnPlan: IRecipeCockpitUpdaterColumnPlan) => PlannedField | undefined): PlannedField[] {
        if ( !parentNameTag?.plansByObjectApiName.get(objectApiName)?.isTagged || plannedFields.some(plannedField => plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME) ) {
            return [];
        }
        const nameColumnPlan = parentNameTag.nameColumnPlansByObjectApiName.get(objectApiName)?.find(columnPlan => columnPlan.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME);
        const plannedNameField = nameColumnPlan ? planFieldFromItsPlan(nameColumnPlan) : undefined;
        return plannedNameField ? [plannedNameField] : [];
    }

    // EACH FIELD FILLED, AS THE CONFIRMATION LISTS IT; A TAGGED Name SAYS SO, AND ONE NOT TICKED IS A LINE OF ITS OWN
    static describeFieldLines<PlannedField extends IPlannedFieldName>(plannedFields: readonly PlannedField[], describeField: (plannedField: PlannedField) => string,
                                                                      tagPlan: ParentNameTagPlan | undefined, rootObjectApiName: string | undefined): string[] {
        const isTagged = tagPlan?.isTagged === true;
        const tagText = `the Name of the loaded ${rootObjectApiName} record it sits under`;
        const fieldLines = plannedFields.map(plannedField => describeField(plannedField)
            + ( isTagged && plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME ? `, after ${tagText}` : '' ));
        return isTagged && !plannedFields.some(plannedField => plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME)
            ? [...fieldLines, `  ${RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME} -- ${tagText}`]
            : fieldLines;
    }

    // THE PREVIEW'S COLUMNS AFTER ITS LOOKUPS: THE FIELDS FILLED, AND Name WHEN ONLY THE TAG FILLS IT AND EVERY RECORD GOT ONE,
    // SO A RECORD WHOSE PARENT HAS NO Name IS NEVER SENT AS Name: null AND THE INSERT'S REQUIRED-FIELD CHECK STILL STOPS IT FIRST
    static listFilledFieldApiNames(plannedFields: readonly IPlannedFieldName[], tagPlan: ParentNameTagPlan | undefined, records: readonly Record<string, unknown>[]): string[] {
        const fieldApiNames = plannedFields.map(plannedField => plannedField.fieldApiName);
        const isNameFilledOnlyByTag = tagPlan?.isTagged === true && !fieldApiNames.includes(RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME);
        return isNameFilledOnlyByTag && records.every(record => typeof record[RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME] === 'string')
            ? [...fieldApiNames, RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME]
            : fieldApiNames;
    }

    // A RECORD WITH NO TOP PARENT NAME KEEPS ITS Name AS GENERATED
    static applyParentNameTag(records: Record<string, unknown>[], topParentNames: readonly ( string | undefined )[], tagPlan: ParentNameTagPlan | undefined): void {
        if ( !tagPlan?.isTagged ) {
            return;
        }
        records.forEach((record, recordIndex) => {
            const topParentName = topParentNames[recordIndex];
            if ( topParentName !== undefined ) {
                record[RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME] = RecipeCockpitAdapterParentNameTag.composeTaggedName(topParentName, record[RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME], tagPlan.nameLength);
            }
        });
    }

}
