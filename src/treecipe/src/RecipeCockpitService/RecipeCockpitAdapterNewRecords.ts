import * as vscode from 'vscode';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    IAdaptedRecipeField,
    RecipeCockpitRecipeWriter
} from '../RecipeWriter/RecipeCockpitRecipeWriter';
import {
    NewRecordsReason,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE
} from './RecipeCockpitAdapterConstants';
import { RecipeCockpitQuery } from './RecipeCockpitQuery';
import { RecipeCockpitRecordCreation } from './RecipeCockpitRecordCreation';
import {
    RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE,
    RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL
} from './RecipeCockpitAdapterEdits';
import {
    IRecipeCockpitHeldPrerequisiteStep,
    RecipeCockpitAdapterState
} from './RecipeCockpitAdapterState';
import { RecipeCockpitNewRecordPrerequisites } from './RecipeCockpitNewRecordPrerequisites';
import { RecipeCockpitPrerequisiteRequiredFields } from './RecipeCockpitPrerequisiteRequiredFields';
import {
    ParentNameTagPlan,
    RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME,
    RecipeCockpitAdapterParentNameTag
} from './RecipeCockpitAdapterParentNameTag';
// TYPES ONLY: THE HOST LOADS THIS FILE, NEVER THE OTHER WAY
import type {
    IRecipeCockpitHubForAdapterTab,
    IRecipeCockpitUpdaterLoadStateMessage,
    IRecipeCockpitUpdaterNewRecordsMessage,
    IRecipeCockpitUpdaterNewRecordsPageMessage,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type {
    IRecipeCockpitUpdaterColumnPlan,
    RecipeCockpitUpdaterValueGenerator
} from './RecipeCockpitAdapterEdits';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    "Generate new records" (#722, slice C of #719): new records of an object the tree already
    has, under the records a load read of the object above it. The reader ticks the fields, may
    type a fixed value or an expression for one, and sets a count per loaded parent record; the
    recipe's own backend then generates count x parents records, each given a loaded parent's Id.

    Everything is held on the HOST, one set per object, beside the loaded records it was made
    under and let go with them. Nothing is written to the org or to the recipe: slice D inserts.
    A field is generated from the column plan the load made for it (#721), so its lock, its
    expression and what a typed value is held to are the record table's own.
*/

export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL = 'Generate records';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE;
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_FIXED_ONLY_REFUSAL = 'it takes a fixed value only, since this recipe\'s faker backend writes no expression for its type in the org.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_EXPRESSION_REASON = 'its recipe has no faker expression for it. Type a value for it, or untick it.';

type GenerateNewRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'generateUpdaterNewRecords' }>;
type NewRecordsPageAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'postUpdaterNewRecordsPage' }>;
type PlannedFieldSource = 'recipe' | 'recipeEdit' | 'recipeFixed' | 'orgExpression' | 'expression' | 'fixed';

interface IPlannedNewRecordField {
    fieldApiName: string;
    source: PlannedFieldSource;
    // WHAT THE CONFIRMATION SHOWS
    shownValue: string;
    // THE SCALAR A ONE-OBJECT RECIPE GENERATES FROM; ABSENT FOR A FIXED VALUE, WHICH NO BACKEND RUNS FOR
    valueText?: string;
    fixedValue?: unknown;
    // THE FIELD AS THE ADAPTED RECIPE WRITES IT ONCE THE RECORDS ARE INSERTED (#725)
    adaptedRecipeField: Omit<IAdaptedRecipeField, 'objectApiName' | 'fieldApiName'>;
}

// WHAT NEW RECORDS OF ONE OBJECT GO UNDER AND WHAT EACH FIELD IS HELD TO
export interface IRecipeCockpitNewRecordsTarget {
    parentObjectApiName: string;
    lookupFieldApiName: string;
    parentRecordIds: string[];
    columnPlans: IRecipeCockpitUpdaterColumnPlan[];
    // THE CHILD Add to data set PREPARED, WHICH THE RECIPE DOES NOT HAVE
    isOrgOnlyObject?: true;
}

const SOURCE_LABELS: Record<PlannedFieldSource, string> = {
    recipe: 'recipe expression',
    recipeEdit: 'expression edited on the Treecipe tab',
    recipeFixed: 'fixed value from the Treecipe tab',
    orgExpression: 'expression the recipe\'s backend writes for its type in the org',
    expression: 'expression typed here',
    fixed: 'fixed value typed here'
};

export class RecipeCockpitAdapterNewRecords {

    /*
        The loaded Ids of the object new records of objectApiName go under by lookupFieldApiName (the
        first lookup it has when none is named), in load order: the ones the records are spread
        under. Undefined when the load did not read that object, empty when it read none of it.
    */
    static listParentRecordIds(objectApiName: string, lookupFieldApiName?: string): string[] | undefined {
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const parentLookup = this.findParentLookup(objectApiName, lookupFieldApiName);
        const parentRecords = parentLookup ? heldRecords?.recordsByObjectApiName.get(parentLookup.parentObjectApiName) : undefined;
        return parentRecords?.flatMap(parentRecord => {
            const parentRecordId = RecipeCockpitQuery.readLinkedRecordId(parentRecord, 'Id');
            return parentRecordId === undefined ? [] : [parentRecordId];
        });
    }

    // ONE OF THE OBJECT'S LOOKUPS TO AN OBJECT OF THE LOAD (#735), BY NAME, OR THE FIRST WHEN NONE IS NAMED
    private static findParentLookup(objectApiName: string, lookupFieldApiName?: string): { fieldApiName: string; parentObjectApiName: string } | undefined {
        const parentLookups = RecipeCockpitAdapterState.heldUpdaterRecords?.newRecordsTargetsByObjectApiName.get(objectApiName)?.parentLookups ?? [];
        return lookupFieldApiName === undefined ? parentLookups[0] : parentLookups.find(parentLookup => parentLookup.fieldApiName === lookupFieldApiName);
    }

    /*
        What new records of an object go under and are generated from, or undefined when none can
        be: a TREE object below the parent, whether or not the load read any of it (#735: the chosen
        lookup to an object of the load, that object's loaded records and the column plans made from
        the recipe), or the ORG-ONLY child Add to data set prepared for this card and this load (#447:
        its lookup, the parents it was prepared under, and its retrieved fields as plans). One answer
        for the router and the run.
    */
    static resolveTarget(objectApiName: string, treeKey: string, lookupFieldApiName?: string): IRecipeCockpitNewRecordsTarget | undefined {

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        if ( !heldRecords ) {
            return undefined;
        }

        const newRecordsTarget = heldRecords.newRecordsTargetsByObjectApiName.get(objectApiName);
        if ( newRecordsTarget ) {
            const parentLookup = this.findParentLookup(objectApiName, lookupFieldApiName);
            return parentLookup
                ? { parentObjectApiName: parentLookup.parentObjectApiName, lookupFieldApiName: parentLookup.fieldApiName, parentRecordIds: this.listParentRecordIds(objectApiName, parentLookup.fieldApiName) ?? [], columnPlans: newRecordsTarget.columnPlans }
                : undefined;
        }

        const heldChild = RecipeCockpitAdapterState.heldAdapterChild;
        if ( !heldChild || heldChild.resultKey !== heldRecords.resultKey || heldChild.treeKey !== treeKey || heldChild.childObjectApiName !== objectApiName
                || ( lookupFieldApiName !== undefined && lookupFieldApiName !== heldChild.lookupFieldApiName ) ) {
            return undefined;
        }

        // A WHOLE-STRING NICKNAME IS A REFERENCE TO faker-js AND THE INSERT'S Id SWAP, NEVER TEXT: THE CHILD'S BLOCK HAS ONE OF ITS OWN
        const recipeNicknames = [`${objectApiName}_Adapter_NickName`];
        return {
            parentObjectApiName: heldChild.parentObjectApiName,
            lookupFieldApiName: heldChild.lookupFieldApiName,
            parentRecordIds: heldChild.parentRecordIds,
            isOrgOnlyObject: true,
            columnPlans: [...heldChild.fields.values()].map((offeredField): IRecipeCockpitUpdaterColumnPlan => offeredField.lockReason !== undefined
                ? { fieldApiName: offeredField.fieldViewModel.fieldApiName, lockReason: offeredField.lockReason }
                : {
                    fieldApiName: offeredField.fieldViewModel.fieldApiName,
                    typing: { fieldViewModel: offeredField.fieldViewModel, declaredPicklistValues: offeredField.picklistValues.length > 0 ? offeredField.picklistValues : undefined, recipeNicknames: recipeNicknames, isOrgOnly: true },
                    ...( offeredField.expression !== undefined
                        ? { generation: { source: 'orgExpression' as const, valueText: RecipeCockpitRecipeWriter.toFixedValueScalar({ value: offeredField.expression, kind: 'expression' }), isOrgOnly: true as const } }
                        : {} )
                })
        };

    }

    static async generateFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                   panelState: IRecipeCockpitPanelState,
                                   generateAction: GenerateNewRecordsAction,
                                   generateValues: RecipeCockpitUpdaterValueGenerator) {

        const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: generateAction.treeKey, runKind: 'generateNew', objectApiName: generateAction.objectApiName };

        if ( RecipeCockpitAdapterState.isUpdaterLoadInFlight ) {
            hub.postToPanel(cockpitPanel, RecipeCockpitAdapterState.updaterLoadRunStateMessage ?? notRunning);
            return;
        }

        RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;
        RecipeCockpitAdapterState.setUpdaterLoadState(hub, { ...notRunning, isRunning: true });

        try {
            await this.performGenerate(hub, cockpitPanel, panelState, generateAction, generateValues);
        } finally {
            RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
            RecipeCockpitAdapterState.setUpdaterLoadState(hub, notRunning);
        }

    }

    private static async performGenerate(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                         panelState: IRecipeCockpitPanelState,
                                         generateAction: GenerateNewRecordsAction,
                                         generateValues: RecipeCockpitUpdaterValueGenerator) {

        const { treeKey, renderSequence, objectApiName, lookupFieldApiName: chosenLookupFieldApiName, countPerParent, fieldRequests } = generateAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const target = this.resolveTarget(objectApiName, treeKey, chosenLookupFieldApiName);
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No new ${objectApiName} records were generated: ${reason}`));

        if ( !clickedRecipeDataMessage || clickedRecipeDataMessage.renderSequence !== renderSequence || !heldRecords || heldRecords.renderSequence !== renderSequence || !target ) {
            return;
        }

        const { columnPlans, parentObjectApiName, lookupFieldApiName, parentRecordIds } = target;

        const fakerService = hub.readTreeFakerService(panelState, treeKey);
        if ( !fakerService ) {
            refuse('this card has no single recipe file whose faker backend can be told.');
            return;
        }

        const plannedFields: IPlannedNewRecordField[] = [];

        for ( const fieldRequest of fieldRequests ) {

            const fieldLabel = `${objectApiName}.${fieldRequest.fieldApiName}`;
            const columnPlan = columnPlans.find(candidatePlan => candidatePlan.fieldApiName === fieldRequest.fieldApiName);

            if ( !columnPlan || columnPlan.lockReason !== undefined || !columnPlan.typing ) {
                refuse(`${fieldLabel} cannot be filled${columnPlan?.lockReason ? `: ${columnPlan.lockReason}` : ''}.`);
                return;
            }

            if ( fieldRequest.value === undefined ) {
                const plannedField = this.planFieldFromItsPlan(columnPlan);
                if ( !plannedField ) {
                    refuse(`${fieldLabel}: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_EXPRESSION_REASON}`);
                    return;
                }
                plannedFields.push(plannedField);
                continue;
            }

            const valueRefusal = columnPlan.typing.recipeNicknames.includes(fieldRequest.value)
                ? `"${fieldRequest.value}" ${RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL}`
                : hub.validateFixedValueInput(fieldRequest.value, columnPlan.typing.fieldViewModel, columnPlan.typing.declaredPicklistValues);
            if ( valueRefusal !== undefined ) {
                refuse(`${fieldLabel}: ${valueRefusal}`);
                return;
            }

            const valueKind = hub.resolveFixedValueKind(fieldRequest.value, columnPlan.typing.fieldViewModel);
            // AS Add to data set REFUSES IT (#447): A TYPE THE BACKEND WRITES NO EXPRESSION FOR IN THE ORG TAKES A FIXED VALUE ONLY
            if ( valueKind === 'expression' && columnPlan.typing.isOrgOnly && !columnPlan.generation ) {
                refuse(`${fieldLabel}: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_FIXED_ONLY_REFUSAL}`);
                return;
            }
            const typedScalar = RecipeCockpitRecipeWriter.toFixedValueScalar({ value: fieldRequest.value, kind: valueKind });
            const typedRecipeField = { valueText: typedScalar, ...( columnPlan.typing.isOrgOnly ? { isOrgOnly: true as const } : {} ) };
            plannedFields.push(valueKind === 'expression'
                ? { fieldApiName: columnPlan.fieldApiName, source: 'expression', shownValue: fieldRequest.value, valueText: typedScalar, adaptedRecipeField: typedRecipeField }
                : { fieldApiName: columnPlan.fieldApiName, source: 'fixed', shownValue: fieldRequest.value, fixedValue: RecipeCockpitAdapterState.toUpdaterFixedValue(fieldRequest.value, valueKind), adaptedRecipeField: typedRecipeField });

        }

        if ( generateAction.prerequisiteCounts ) {
            await this.performGenerateWithPrerequisites(hub, cockpitPanel, panelState, generateAction, generateValues, fakerService, plannedFields);
            return;
        }

        const parentRecordIdsByRecord = RecipeCockpitRecordCreation.spreadParentIds(parentRecordIds, countPerParent);
        if ( !parentRecordIdsByRecord ) {
            refuse(NewRecordsReason.describeNoParents(objectApiName, parentObjectApiName));
            return;
        }

        const recordCount = parentRecordIdsByRecord.length;
        const describeRecords = (count: number, describedObjectApiName: string) => `${count} ${describedObjectApiName} ${count === 1 ? 'record' : 'records'}`;
        const parentNameTag = generateAction.isTaggedWithParentName ? this.planParentNameTag(heldRecords, [{ objectApiName: objectApiName, columnPlans: columnPlans }]) : undefined;
        plannedFields.push(...this.planTaggedNameField(plannedFields, objectApiName, parentNameTag));
        const fieldLines = this.describeFieldLines(plannedFields, parentNameTag?.plansByObjectApiName.get(objectApiName), parentNameTag?.rootObjectApiName);
        const answer = await hub.confirmInPanel(
            `Generate ${describeRecords(recordCount, `new ${objectApiName}`)} under the loaded ${parentObjectApiName} records?`,
            {
                summary: [
                    `${countPerParent} per ${parentObjectApiName} record, under ${describeRecords(parentRecordIds.length, parentObjectApiName)}: ${describeRecords(recordCount, objectApiName)}`,
                    '',
                    `Generated by the recipe's own backend, ${fakerService}. ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE}`
                ],
                // AN EXPRESSION TYPED HERE IS CODE THE BACKEND RUNS, SO IT STAYS ON SCREEN RATHER THAN FOLDED IN THE FIELDS SECTION
                warnings: plannedFields
                    .filter(plannedField => plannedField.source === 'expression')
                    .map(plannedField => `Runs the expression typed for ${objectApiName}.${plannedField.fieldApiName}: ${plannedField.shownValue}`),
                sections: [
                    {
                        title: 'Fields',
                        count: fieldLines.length + 1,
                        lines: [
                            `  ${lookupFieldApiName} -- the Id of a loaded ${parentObjectApiName} record, ${countPerParent} in a row`,
                            ...fieldLines
                        ]
                    },
                    ...( parentNameTag ? [parentNameTag.section] : [] )
                ]
            },
            RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL
        );

        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords;

        if ( answer !== RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL || !isStillCurrent() ) {
            return;
        }

        const generatedFields = plannedFields.flatMap(plannedField => plannedField.valueText === undefined ? [] : [{ fieldApiName: plannedField.fieldApiName, valueText: plannedField.valueText }]);
        // EVERY FIELD FIXED: THERE IS NOTHING FOR A BACKEND TO GENERATE, SO NONE RUNS
        let generation: Awaited<ReturnType<RecipeCockpitUpdaterValueGenerator>> = generatedFields.length === 0
            ? { records: Array.from({ length: recordCount }, () => ({ attributes: { type: objectApiName } })) }
            : { isCancelled: true };

        if ( generatedFields.length > 0 ) {
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: generating ${describeRecords(recordCount, `new ${objectApiName}`)} with ${fakerService}`),
                cancellable: true
            }, async (progress, cancellationToken) => {
                generation = await generateValues(fakerService, objectApiName, recordCount, generatedFields, () => cancellationToken.isCancellationRequested,
                                                  (generatedCount: number) => progress.report({ message: `${generatedCount} of ${recordCount}` }));
            });
        }

        const finishedGeneration = generation as Awaited<ReturnType<RecipeCockpitUpdaterValueGenerator>>;

        if ( 'refusal' in finishedGeneration ) {
            refuse(finishedGeneration.refusal);
            return;
        }
        if ( 'isCancelled' in finishedGeneration ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`Generating the new ${objectApiName} records was cancelled, so none were kept.`));
            return;
        }
        if ( !isStillCurrent() ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`The new ${objectApiName} records were not kept: the run on screen or its records changed while they were generated. Generate them again.`));
            return;
        }
        // A RUN THAT ANSWERED ANOTHER NUMBER OF RECORDS WOULD LEAVE A PARENT WITH TOO FEW OR A RECORD WITH NO PARENT
        if ( finishedGeneration.records.length !== recordCount ) {
            refuse(`${fakerService} generated ${finishedGeneration.records.length} records where ${recordCount} were asked for.`);
            return;
        }

        // EACH CHUNK OF A RUN NUMBERS ITS referenceIds FROM 1, SO EVERY RECORD IS GIVEN ONE BY ITS PLACE IN THE WHOLE SET, OR AN INSERT WOULD READ TWO RECORDS AS ONE
        const records = finishedGeneration.records;
        records.forEach((record, recordIndex) => {
            const attributes = record.attributes && typeof record.attributes === 'object' ? record.attributes as Record<string, unknown> : {};
            record.attributes = { ...attributes, referenceId: `${objectApiName}_Adapter_Reference_${recordIndex + 1}` };
            record[lookupFieldApiName] = parentRecordIdsByRecord[recordIndex];
            plannedFields.forEach(plannedField => {
                // A BACKEND THAT WROTE NO VALUE FOR A FIELD (A null EXPRESSION) GIVES IT NONE, NEVER ANOTHER RECORD'S
                record[plannedField.fieldApiName] = plannedField.valueText === undefined ? plannedField.fixedValue : record[plannedField.fieldApiName] ?? null;
            });
        });
        if ( parentNameTag ) {
            this.applyParentNameTag(records, parentRecordIdsByRecord.map(parentRecordId => parentNameTag.topParentNamesByRecordId.get(parentRecordId)), parentNameTag.plansByObjectApiName.get(objectApiName));
        }

        if ( RecipeCockpitAdapterState.heldUpdaterNewRecords?.resultKey !== heldRecords.resultKey ) {
            RecipeCockpitAdapterState.heldUpdaterNewRecords = { resultKey: heldRecords.resultKey, byObjectApiName: new Map() };
        }
        RecipeCockpitAdapterState.heldUpdaterNewRecords.byObjectApiName.set(objectApiName, {
            parentObjectApiName: parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            countPerParent: countPerParent,
            columnFieldApiNames: [lookupFieldApiName, ...this.listFilledFieldApiNames(plannedFields, parentNameTag?.plansByObjectApiName.get(objectApiName), records)],
            records: records,
            adaptedRecipeFields: plannedFields.map(plannedField => ({ objectApiName: objectApiName, fieldApiName: plannedField.fieldApiName, ...plannedField.adaptedRecipeField })),
            isOrgOnlyObject: target.isOrgOnlyObject === true
        });

        const firstPage = this.buildPage(objectApiName, 0);
        if ( !firstPage ) {
            return;
        }

        const newRecordsMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
            command: 'updaterNewRecords',
            renderSequence: renderSequence,
            treeKey: treeKey,
            objectApiName: objectApiName,
            parentObjectApiName: parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            countPerParent: countPerParent,
            recordCount: records.length,
            pageCount: Math.ceil(records.length / RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE),
            columns: firstPage.columns,
            rows: firstPage.rows
        };
        panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), newRecordsMessage];
        hub.postToPanel(cockpitPanel, newRecordsMessage);

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(
            `Generated ${describeRecords(records.length, `new ${objectApiName}`)}, ${countPerParent} per loaded ${parentObjectApiName} record. Nothing was written to the org.`));

    }

    // A FIELD FILLED FROM WHAT THE LOAD PLANNED FOR ITS COLUMN: THE TREECIPE TAB'S FIXED VALUE OR EDIT FIRST, THEN THE RECIPE'S EXPRESSION. UNDEFINED WHEN THE PLAN HAS NOTHING TO GENERATE FROM
    private static planFieldFromItsPlan(columnPlan: IRecipeCockpitUpdaterColumnPlan): IPlannedNewRecordField | undefined {

        const generation = columnPlan.generation;
        if ( !generation || !columnPlan.typing || columnPlan.lockReason !== undefined ) {
            return undefined;
        }

        // AS AN UPDATE RECORDS IT (#448): THE RECIPE'S OWN VALUE KEEPS ITS LINES, AN ORG-ONLY FIELD IS ADDED TO THE BLOCK
        const adaptedRecipeField = {
            valueText: generation.recipeValueText ?? generation.valueText,
            ...( generation.source === 'orgExpression' ? {} : { isRecipeValue: true as const } ),
            ...( columnPlan.typing.isOrgOnly ? { isOrgOnly: true as const } : {} )
        };

        return generation.source === 'recipeFixed'
            ? { fieldApiName: columnPlan.fieldApiName, source: 'recipeFixed', shownValue: generation.valueText, fixedValue: generation.fixedValue, adaptedRecipeField: adaptedRecipeField }
            : { fieldApiName: columnPlan.fieldApiName, source: generation.source, shownValue: this.readScalarText(generation.valueText), valueText: generation.valueText, adaptedRecipeField: adaptedRecipeField };

    }

    /*
        Generate records for an object that needs parents the load does not have (#751): each
        prerequisite's new records first, parents before children, then the object's own, in one
        confirmation and one run. A prerequisite is filled with every field the load planned a
        value for -- the fields its own Generate new records view starts ticked -- and with every
        field it requires (#809); the object asked about with the fields the reader ticked. Every lookup the chain needs is set: to a loaded
        record's Id, or to the referenceId of a new record generated earlier in this run, which the
        insert swaps for the Id the org gives it. Held with the object, and let go with it.
    */
    private static async performGenerateWithPrerequisites(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                                          panelState: IRecipeCockpitPanelState,
                                                          generateAction: GenerateNewRecordsAction,
                                                          generateValues: RecipeCockpitUpdaterValueGenerator,
                                                          fakerService: Parameters<RecipeCockpitUpdaterValueGenerator>[0],
                                                          objectPlannedFields: IPlannedNewRecordField[]) {

        const { treeKey, renderSequence, objectApiName, countPerParent } = generateAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No new ${objectApiName} records were generated: ${reason}`));

        if ( !clickedRecipeDataMessage || !heldRecords || !generateAction.prerequisiteCounts ) {
            return;
        }

        const prerequisiteGraph = heldRecords.prerequisiteGraph;
        const chain = RecipeCockpitNewRecordPrerequisites.findChain({ ...prerequisiteGraph, objectApiName: objectApiName, chosenLookupFieldApiName: generateAction.lookupFieldApiName, tickedOptionalLookupKeys: generateAction.tickedOptionalLookupKeys });
        const steps = chain && !chain.blocker ? RecipeCockpitNewRecordPrerequisites.listSteps(objectApiName, chain) : [];
        const stepCounts = RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps, prerequisiteGraph.objects,
            new Map([...generateAction.prerequisiteCounts.map(prerequisiteCount => [prerequisiteCount.objectApiName, prerequisiteCount.countPerParent] as const), [objectApiName, countPerParent]]));

        if ( !chain || chain.prerequisites.length === 0 || !stepCounts || chain.underLookupFieldApiName === undefined ) {
            refuse('the objects to create first are no longer the ones counted. Generate the records again.');
            return;
        }

        const describeRecords = (count: number, describedObjectApiName: string) => `${count} ${describedObjectApiName} ${count === 1 ? 'record' : 'records'}`;
        const describeCount = (stepCount: typeof stepCounts[number]) => stepCount.primaryParentObjectApiName === undefined
            ? `${stepCount.countPerParent} in all`
            : `${stepCount.countPerParent} per ${stepCount.primaryParentObjectApiName} record`;
        const prerequisiteObjectApiNames = new Set(chain.prerequisites.map(prerequisite => prerequisite.objectApiName));
        const parentNameTag = generateAction.isTaggedWithParentName
            ? this.planParentNameTag(heldRecords, steps.map(step => ({ objectApiName: step.objectApiName, columnPlans: heldRecords.newRecordsTargetsByObjectApiName.get(step.objectApiName)?.columnPlans ?? [] })))
            : undefined;

        const plannedSteps = steps.map((step, stepIndex) => {
            const columnPlans = heldRecords.newRecordsTargetsByObjectApiName.get(step.objectApiName)?.columnPlans ?? heldRecords.prerequisiteColumnPlansByObjectApiName.get(step.objectApiName) ?? [];
            const primaryLookup = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName);
            const requiredColumnPlans = RecipeCockpitPrerequisiteRequiredFields.listStepRequiredPlans(
                heldRecords.requiredColumnPlansByObjectApiName.get(step.objectApiName) ?? [], columnPlans, step.lookups.map(wiredLookup => wiredLookup.fieldApiName));
            const untaggedPlannedFields = step.objectApiName === objectApiName
                ? objectPlannedFields
                : RecipeCockpitPrerequisiteRequiredFields.withRequiredPlans(columnPlans, requiredColumnPlans).flatMap(columnPlan => this.planFieldFromItsPlan(columnPlan) ?? []);
            const plannedFields = [...untaggedPlannedFields, ...this.planTaggedNameField(untaggedPlannedFields, step.objectApiName, parentNameTag)];
            return {
                step: step,
                unfilledRequiredFieldReason: step.objectApiName === objectApiName
                    ? undefined
                    : RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason(step.objectApiName, requiredColumnPlans, plannedFields.map(plannedField => plannedField.fieldApiName)),
                stepCount: stepCounts[stepIndex],
                // THE LOOKUP THE COUNT IS PER RECORD OF FIRST, AS THE PREVIEW'S COLUMNS RUN
                lookups: [...( primaryLookup ? [primaryLookup] : [] ), ...step.lookups.filter(wiredLookup => wiredLookup !== primaryLookup)]
                    .map(wiredLookup => ({ ...wiredLookup, isNewParent: prerequisiteObjectApiNames.has(wiredLookup.parentObjectApiName) })),
                plannedFields: plannedFields
            };
        });

        const unfilledRequiredFieldReason = plannedSteps.find(plannedStep => plannedStep.unfilledRequiredFieldReason !== undefined)?.unfilledRequiredFieldReason;
        if ( unfilledRequiredFieldReason !== undefined ) {
            refuse(unfilledRequiredFieldReason);
            return;
        }
        const totalRecordCount = stepCounts.reduce((total, stepCount) => total + stepCount.recordCount, 0);

        const answer = await hub.confirmInPanel(
            `Generate ${describeRecords(totalRecordCount, 'new')} of ${steps.length} objects: ${objectApiName} and the records it needs first?`,
            {
                summary: [
                    ...plannedSteps.map(plannedStep => `${describeRecords(plannedStep.stepCount.recordCount, plannedStep.step.objectApiName)}, ${describeCount(plannedStep.stepCount)}`),
                    '',
                    `Created in this order, parents first. Generated by the recipe's own backend, ${fakerService}. ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE}`
                ],
                // AN EXPRESSION TYPED HERE IS CODE THE BACKEND RUNS, SO IT STAYS ON SCREEN RATHER THAN FOLDED IN THE FIELDS SECTION
                warnings: objectPlannedFields
                    .filter(plannedField => plannedField.source === 'expression')
                    .map(plannedField => `Runs the expression typed for ${objectApiName}.${plannedField.fieldApiName}: ${plannedField.shownValue}`),
                sections: [
                    ...plannedSteps.map(plannedStep => {
                        const fieldLines = this.describeFieldLines(plannedStep.plannedFields, parentNameTag?.plansByObjectApiName.get(plannedStep.step.objectApiName), parentNameTag?.rootObjectApiName);
                        return {
                            title: `Fields of ${plannedStep.step.objectApiName}`,
                            count: plannedStep.lookups.length + fieldLines.length,
                            lines: [
                                ...plannedStep.lookups.map(wiredLookup => `  ${wiredLookup.fieldApiName} -- ${wiredLookup.isNewParent ? `a new ${wiredLookup.parentObjectApiName} record of this run` : `the Id of a loaded ${wiredLookup.parentObjectApiName} record`}`),
                                ...fieldLines
                            ]
                        };
                    }),
                    ...( parentNameTag ? [parentNameTag.section] : [] )
                ]
            },
            RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL
        );

        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords;

        if ( answer !== RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL || !isStillCurrent() ) {
            return;
        }

        // EACH STEP'S RECORDS AS ITS BACKEND RUN ANSWERED THEM, OR WHY THE WHOLE RUN KEEPS NONE
        const generatedRecordsByStep: Record<string, unknown>[][] = [];
        let stopText: string | undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: generating ${describeRecords(totalRecordCount, 'new')} of ${steps.length} objects with ${fakerService}`),
            cancellable: true
        }, async (progress, cancellationToken) => {

            for ( const plannedStep of plannedSteps ) {

                const stepObjectApiName = plannedStep.step.objectApiName;
                const recordCount = plannedStep.stepCount.recordCount;
                const generatedFields = plannedStep.plannedFields.flatMap(plannedField => plannedField.valueText === undefined ? [] : [{ fieldApiName: plannedField.fieldApiName, valueText: plannedField.valueText }]);
                // EVERY FIELD FIXED: THERE IS NOTHING FOR A BACKEND TO GENERATE, SO NONE RUNS
                const generation = generatedFields.length === 0
                    ? { records: Array.from({ length: recordCount }, (): Record<string, unknown> => ({ attributes: { type: stepObjectApiName } })) }
                    : await generateValues(fakerService, stepObjectApiName, recordCount, generatedFields, () => cancellationToken.isCancellationRequested,
                                           (generatedCount: number) => progress.report({ message: `${stepObjectApiName}: ${generatedCount} of ${recordCount}` }));

                if ( 'refusal' in generation ) {
                    stopText = `No new ${objectApiName} records were generated: ${stepObjectApiName} could not be generated. ${generation.refusal}`;
                    return;
                }
                if ( 'isCancelled' in generation ) {
                    stopText = `Generating the new ${objectApiName} records and the records they need first was cancelled, so none were kept.`;
                    return;
                }
                // A RUN THAT ANSWERED ANOTHER NUMBER OF RECORDS WOULD LEAVE A PARENT WITH TOO FEW OR A RECORD WITH NO PARENT
                if ( generation.records.length !== recordCount ) {
                    stopText = `No new ${objectApiName} records were generated: ${fakerService} generated ${generation.records.length} ${stepObjectApiName} records where ${recordCount} were asked for.`;
                    return;
                }

                generatedRecordsByStep.push(generation.records);

            }

        });

        if ( stopText === undefined && !isStillCurrent() ) {
            stopText = `The new ${objectApiName} records were not kept: the run on screen or its records changed while they were generated. Generate them again.`;
        }
        if ( stopText !== undefined ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(stopText));
            return;
        }

        // WHAT A LOOKUP CAN POINT AT: THE referenceIds OF THE NEW RECORDS OF A STEP ALREADY BUILT, ELSE THE Ids THE LOAD READ
        const newReferenceIdsByObjectApiName = new Map<string, string[]>();
        // A NEW RECORD'S TOP PARENT IS ITS NEW PARENT'S, SO THE TAG IS PASSED DOWN BY referenceId, EVEN THROUGH AN OBJECT THAT IS NOT TAGGED ITSELF
        const topParentNamesByNewReferenceId = new Map<string, string>();
        const findTopParentName = (parentId: string | undefined) => parentId === undefined ? undefined : parentNameTag?.topParentNamesByRecordId.get(parentId) ?? topParentNamesByNewReferenceId.get(parentId);
        const listParentIds = (parentObjectApiName: string) => newReferenceIdsByObjectApiName.get(parentObjectApiName) ?? this.listLoadedRecordIds(parentObjectApiName);

        const heldSteps = plannedSteps.map((plannedStep, stepIndex): IRecipeCockpitHeldPrerequisiteStep | undefined => {

            const stepObjectApiName = plannedStep.step.objectApiName;
            const records = generatedRecordsByStep[stepIndex];
            const parentIdsByLookup = plannedStep.lookups.map((wiredLookup, lookupIndex) => {
                const parentIds = listParentIds(wiredLookup.parentObjectApiName);
                // THE FIRST LOOKUP IS THE ONE THE COUNT IS PER RECORD OF, WHEN THE STEP HAS ONE: ITS PARENTS EACH GET countPerParent IN A ROW. ANY OTHER TAKES ITS PARENTS IN TURN
                return lookupIndex === 0 && plannedStep.step.primaryLookupFieldApiName !== undefined
                    ? RecipeCockpitRecordCreation.spreadParentIds(parentIds, plannedStep.stepCount.countPerParent) ?? []
                    : records.map((_record, recordIndex) => parentIds[recordIndex % parentIds.length]);
            });
            if ( parentIdsByLookup.some(parentIds => parentIds.length !== records.length || parentIds.some(parentId => parentId === undefined)) ) {
                return undefined;
            }

            const referenceIds = records.map((_record, recordIndex) => `${stepObjectApiName}_Adapter_Reference_${recordIndex + 1}`);
            records.forEach((record, recordIndex) => {
                const attributes = record.attributes && typeof record.attributes === 'object' ? record.attributes as Record<string, unknown> : {};
                record.attributes = { ...attributes, referenceId: referenceIds[recordIndex] };
                plannedStep.lookups.forEach((wiredLookup, lookupIndex) => { record[wiredLookup.fieldApiName] = parentIdsByLookup[lookupIndex][recordIndex]; });
                plannedStep.plannedFields.forEach(plannedField => {
                    record[plannedField.fieldApiName] = plannedField.valueText === undefined ? plannedField.fixedValue : record[plannedField.fieldApiName] ?? null;
                });
            });
            newReferenceIdsByObjectApiName.set(stepObjectApiName, referenceIds);
            if ( parentNameTag ) {
                const topParentNames = records.map((_record, recordIndex) => parentIdsByLookup.map(parentIds => findTopParentName(parentIds[recordIndex])).find(topParentName => topParentName !== undefined));
                topParentNames.forEach((topParentName, recordIndex) => { if ( topParentName !== undefined ) { topParentNamesByNewReferenceId.set(referenceIds[recordIndex], topParentName); } });
                this.applyParentNameTag(records, topParentNames, parentNameTag.plansByObjectApiName.get(stepObjectApiName));
            }

            return {
                objectApiName: stepObjectApiName,
                countPerParent: plannedStep.stepCount.countPerParent,
                lookups: plannedStep.lookups,
                columnFieldApiNames: [...plannedStep.lookups.map(wiredLookup => wiredLookup.fieldApiName), ...this.listFilledFieldApiNames(plannedStep.plannedFields, parentNameTag?.plansByObjectApiName.get(stepObjectApiName), records)],
                records: records,
                adaptedRecipeFields: plannedStep.plannedFields.map(plannedField => ({ objectApiName: stepObjectApiName, fieldApiName: plannedField.fieldApiName, ...plannedField.adaptedRecipeField }))
            };

        });

        const objectStep = heldSteps[heldSteps.length - 1];
        if ( !objectStep || heldSteps.some(heldStep => heldStep === undefined) ) {
            refuse('a new record was left with no record to go under. Load the records again, then generate them again.');
            return;
        }
        const prerequisiteSteps = heldSteps.slice(0, -1) as IRecipeCockpitHeldPrerequisiteStep[];
        const underLookup = objectStep.lookups[0];

        if ( RecipeCockpitAdapterState.heldUpdaterNewRecords?.resultKey !== heldRecords.resultKey ) {
            RecipeCockpitAdapterState.heldUpdaterNewRecords = { resultKey: heldRecords.resultKey, byObjectApiName: new Map() };
        }
        RecipeCockpitAdapterState.heldUpdaterNewRecords.byObjectApiName.set(objectApiName, {
            parentObjectApiName: underLookup.parentObjectApiName,
            lookupFieldApiName: underLookup.fieldApiName,
            countPerParent: countPerParent,
            columnFieldApiNames: objectStep.columnFieldApiNames,
            records: objectStep.records,
            adaptedRecipeFields: objectStep.adaptedRecipeFields,
            isOrgOnlyObject: false,
            prerequisiteRun: { steps: prerequisiteSteps, objectLookups: objectStep.lookups }
        });

        const firstPage = this.buildPage(objectApiName, 0);
        if ( !firstPage ) {
            return;
        }

        const newRecordsMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
            command: 'updaterNewRecords',
            renderSequence: renderSequence,
            treeKey: treeKey,
            objectApiName: objectApiName,
            parentObjectApiName: underLookup.parentObjectApiName,
            lookupFieldApiName: underLookup.fieldApiName,
            countPerParent: countPerParent,
            recordCount: objectStep.records.length,
            pageCount: Math.ceil(objectStep.records.length / RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE),
            columns: firstPage.columns,
            rows: firstPage.rows,
            prerequisites: prerequisiteSteps.map((prerequisiteStep, stepIndex) => {
                const tablePage = RecipeCockpitQuery.buildTablePage(prerequisiteStep.records, prerequisiteStep.columnFieldApiNames, [], 0, RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE);
                return { objectApiName: prerequisiteStep.objectApiName, recordCount: prerequisiteStep.records.length, countText: describeCount(stepCounts[stepIndex]), columns: tablePage.columns, rows: tablePage.rows };
            })
        };
        panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), newRecordsMessage];
        hub.postToPanel(cockpitPanel, newRecordsMessage);

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(
            `Generated ${describeRecords(totalRecordCount, 'new')}: ${plannedSteps.map(plannedStep => `${plannedStep.stepCount.recordCount} ${plannedStep.step.objectApiName}`).join(', ')}. Nothing was written to the org.`));

    }

    /*
        "Tag with parent name" (#820), planned before the confirmation: which objects of the run are
        tagged and why the others are not, each loaded record's top parent Name, and the section that
        says so. The tag itself is added to the records after the backend ran, so no backend sees it.
    */
    private static planParentNameTag(heldRecords: NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>,
                                     runObjects: Array<{ objectApiName: string; columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[] }>) {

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
    private static planTaggedNameField(plannedFields: readonly IPlannedNewRecordField[], objectApiName: string,
                                       parentNameTag: ReturnType<typeof RecipeCockpitAdapterNewRecords.planParentNameTag> | undefined): IPlannedNewRecordField[] {
        if ( !parentNameTag?.plansByObjectApiName.get(objectApiName)?.isTagged || plannedFields.some(plannedField => plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME) ) {
            return [];
        }
        const nameColumnPlan = parentNameTag.nameColumnPlansByObjectApiName.get(objectApiName)?.find(columnPlan => columnPlan.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME);
        const plannedNameField = nameColumnPlan ? this.planFieldFromItsPlan(nameColumnPlan) : undefined;
        return plannedNameField ? [plannedNameField] : [];
    }

    // EACH FIELD FILLED, AS THE CONFIRMATION LISTS IT; A TAGGED Name SAYS SO, AND ONE NOT TICKED IS A LINE OF ITS OWN
    private static describeFieldLines(plannedFields: readonly IPlannedNewRecordField[], tagPlan: ParentNameTagPlan | undefined, rootObjectApiName: string | undefined): string[] {
        const isTagged = tagPlan?.isTagged === true;
        const tagText = `the Name of the loaded ${rootObjectApiName} record it sits under`;
        const fieldLines = plannedFields.map(plannedField => `  ${plannedField.fieldApiName} -- ${SOURCE_LABELS[plannedField.source]}: ${plannedField.shownValue}`
            + ( isTagged && plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME ? `, after ${tagText}` : '' ));
        return isTagged && !plannedFields.some(plannedField => plannedField.fieldApiName === RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME)
            ? [...fieldLines, `  ${RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME} -- ${tagText}`]
            : fieldLines;
    }

    // THE PREVIEW'S COLUMNS AFTER ITS LOOKUPS: THE FIELDS FILLED, AND Name WHEN ONLY THE TAG FILLS IT AND EVERY RECORD GOT ONE,
    // SO A RECORD WHOSE PARENT HAS NO Name IS NEVER SENT AS Name: null AND THE INSERT'S REQUIRED-FIELD CHECK STILL STOPS IT FIRST
    private static listFilledFieldApiNames(plannedFields: readonly IPlannedNewRecordField[], tagPlan: ParentNameTagPlan | undefined, records: readonly Record<string, unknown>[]): string[] {
        const fieldApiNames = plannedFields.map(plannedField => plannedField.fieldApiName);
        const isNameFilledOnlyByTag = tagPlan?.isTagged === true && !fieldApiNames.includes(RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME);
        return isNameFilledOnlyByTag && records.every(record => typeof record[RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME] === 'string')
            ? [...fieldApiNames, RECIPE_COCKPIT_PARENT_NAME_FIELD_API_NAME]
            : fieldApiNames;
    }

    // A RECORD WITH NO TOP PARENT NAME KEEPS ITS Name AS GENERATED
    private static applyParentNameTag(records: Record<string, unknown>[], topParentNames: readonly ( string | undefined )[], tagPlan: ParentNameTagPlan | undefined): void {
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

    // THE Ids OF AN OBJECT'S LOADED RECORDS, IN LOAD ORDER
    private static listLoadedRecordIds(objectApiName: string): string[] {
        return ( RecipeCockpitAdapterState.heldUpdaterRecords?.recordsByObjectApiName.get(objectApiName) ?? [] ).flatMap(loadedRecord => {
            const loadedRecordId = RecipeCockpitQuery.readLinkedRecordId(loadedRecord, 'Id');
            return loadedRecordId === undefined ? [] : [loadedRecordId];
        });
    }

    // AN EXPRESSION IS PLANNED AS THE DOUBLE-QUOTED SCALAR A RECIPE HOLDS IT AS; A CONFIRMATION SHOWS THE EXPRESSION ITSELF
    private static readScalarText(valueText: string): string {
        try {
            const scalarValue: unknown = JSON.parse(valueText);
            return typeof scalarValue === 'string' ? scalarValue : valueText;
        } catch {
            return valueText;
        }
    }

    // ONE PAGE OF AN OBJECT'S NEW RECORDS, CUT FROM THE RECORDS THE HOST HOLDS: THE PARENT'S Id FIRST, THEN THE FIELDS FILLED
    static buildPage(objectApiName: string, pageIndex: number): { columns: string[]; rows: string[][] } | undefined {

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
        const objectNewRecords = heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

        if ( !objectNewRecords || pageIndex < 0 || pageIndex * RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE >= objectNewRecords.records.length ) {
            return undefined;
        }

        const tablePage = RecipeCockpitQuery.buildTablePage(objectNewRecords.records, objectNewRecords.columnFieldApiNames, [], pageIndex, RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE);

        return { columns: tablePage.columns, rows: tablePage.rows };

    }

    static postPage(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, pageAction: NewRecordsPageAction) {

        const page = this.buildPage(pageAction.objectApiName, pageAction.pageIndex);
        if ( !page ) {
            return;
        }

        const pageMessage: IRecipeCockpitUpdaterNewRecordsPageMessage = {
            command: 'updaterNewRecordsPage',
            renderSequence: pageAction.renderSequence,
            treeKey: pageAction.treeKey,
            objectApiName: pageAction.objectApiName,
            pageIndex: pageAction.pageIndex,
            rows: page.rows
        };
        hub.postToPanel(cockpitPanel, pageMessage);

    }

}
