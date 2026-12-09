import * as matchers from 'jest-extended';
expect.extend(matchers);

import { IAdapterNewRecordsTag, RecipeCockpitAdapterNewRecordsTag } from '../RecipeCockpitAdapterNewRecordsTag';
import type { IRecipeCockpitUpdaterColumnPlan } from '../RecipeCockpitAdapterEdits';

// The tag's steps within a Generate new records run (#820); the run itself is covered by RecipeCockpitAdapterNewRecords.test.ts
describe('RecipeCockpitAdapterNewRecordsTag', () => {

    const TAGGED = { isTagged: true as const, nameLength: 20 };
    const NOT_TAGGED = { isTagged: false as const, reason: 'its Name cannot be set' };
    const nameColumnPlan = { fieldApiName: 'Name' } as unknown as IRecipeCockpitUpdaterColumnPlan;
    const buildTag = (overrides: Partial<IAdapterNewRecordsTag> = {}): IAdapterNewRecordsTag => ({
        rootObjectApiName: 'Account',
        plansByObjectApiName: new Map([['Quote', TAGGED]]),
        nameColumnPlansByObjectApiName: new Map([['Quote', [nameColumnPlan]]]),
        topParentNamesByRecordId: new Map(),
        section: { title: 'Tag with parent name', count: 1, lines: [] },
        ...overrides
    });

    describe('planParentNameTag', () => {

        it('reads a load with no records of its root: no top parent Names, and an org-only child falls back to its own columns', () => {
            const heldRecords = {
                parentObjectApiName: 'Account',
                recordsByObjectApiName: new Map(),
                nameTagColumnPlansByObjectApiName: new Map(),
                newRecordsTargetsByObjectApiName: new Map()
            } as unknown as Parameters<typeof RecipeCockpitAdapterNewRecordsTag.planParentNameTag>[0];
            const tag = RecipeCockpitAdapterNewRecordsTag.planParentNameTag(heldRecords, [{ objectApiName: 'Quote', columnPlans: [] }]);
            expect(tag.topParentNamesByRecordId.size).toBe(0);
            expect(tag.section.lines).toEqual([
                '  Tagged: none -- each Name starts with the Name of the loaded Account record it sits under, cut to the Name\'s length',
                '  Not tagged: Quote -- the recipe has no Name field for it'
            ]);
        });

    });

    describe('planTaggedNameField', () => {

        const planName = (columnPlan: IRecipeCockpitUpdaterColumnPlan) => ({ fieldApiName: columnPlan.fieldApiName });

        it('adds the Name the load planned when the object is tagged and Name is not ticked', () => {
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([], 'Quote', buildTag(), planName)).toEqual([{ fieldApiName: 'Name' }]);
        });

        it('adds nothing with no tag, an untagged object, a ticked Name, no Name plan, or a Name the planner refuses', () => {
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([], 'Quote', undefined, planName)).toEqual([]);
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([], 'Quote', buildTag({ plansByObjectApiName: new Map([['Quote', NOT_TAGGED]]) }), planName)).toEqual([]);
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([{ fieldApiName: 'Name' }], 'Quote', buildTag(), planName)).toEqual([]);
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([], 'Quote', buildTag({ nameColumnPlansByObjectApiName: new Map() }), planName)).toEqual([]);
            expect(RecipeCockpitAdapterNewRecordsTag.planTaggedNameField([], 'Quote', buildTag(), () => undefined)).toEqual([]);
        });

    });

    describe('applyParentNameTag', () => {

        it('leaves the records as generated when the object is not tagged', () => {
            const records: Record<string, unknown>[] = [{ Name: 'Quote 1' }];
            RecipeCockpitAdapterNewRecordsTag.applyParentNameTag(records, ['Acme'], NOT_TAGGED);
            RecipeCockpitAdapterNewRecordsTag.applyParentNameTag(records, ['Acme'], undefined);
            expect(records).toEqual([{ Name: 'Quote 1' }]);
        });

        it('tags each record that has a top parent Name, and keeps the others as generated', () => {
            const records: Record<string, unknown>[] = [{ Name: 'Quote 1' }, { Name: 'Quote 2' }];
            RecipeCockpitAdapterNewRecordsTag.applyParentNameTag(records, ['Acme', undefined], TAGGED);
            expect(records).toEqual([{ Name: 'Acme – Quote 1' }, { Name: 'Quote 2' }]);
        });

    });

    describe('listFilledFieldApiNames', () => {

        it('adds Name only when the tag alone fills it and every record got one', () => {
            expect(RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames([{ fieldApiName: 'Amount' }], TAGGED, [{ Name: 'Acme' }])).toEqual(['Amount', 'Name']);
            expect(RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames([{ fieldApiName: 'Amount' }], TAGGED, [{ Name: 'Acme' }, {}])).toEqual(['Amount']);
            expect(RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames([{ fieldApiName: 'Name' }], TAGGED, [{ Name: 'Acme' }])).toEqual(['Name']);
            expect(RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames([{ fieldApiName: 'Amount' }], NOT_TAGGED, [{ Name: 'Acme' }])).toEqual(['Amount']);
        });

    });

});
