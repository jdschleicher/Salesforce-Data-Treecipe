import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import { BRANCH_COUNT_FAILURE_RULES, RecipeCockpitBranchCountFailureKind } from '../RecipeCockpitBranchCountFailureKind';

// WHAT ORGS AND jsforce ANSWERED, AS describeThrown KEEPS IT
const RECORDED_FAILURE_REASONS = {
    queryTimeout: 'QUERY_TIMEOUT: Your query request was running for too long.',
    socketTimeout: 'ESOCKETTIMEDOUT',
    connectTimeout: 'connect ETIMEDOUT 13.110.8.20:443',
    requestTimedOut: 'Request timed out after 120000 ms',
    insufficientAccess: 'INSUFFICIENT_ACCESS_OR_READONLY: insufficient access rights on object id',
    unsupportedType: "INVALID_TYPE: \nSELECT Id FROM Gadget__c WHERE Account__c IN ('001000000000001')\n               ^\nERROR at Row:1:Column:16\nsObject type 'Gadget__c' is not supported. If you are attempting to use a custom object, be sure to append the '__c' after the entity name.",
    hiddenLookup: "INVALID_FIELD: \nSELECT Account__c, COUNT(Id) recordCount FROM Gadget__c\n       ^\nERROR at Row:1:Column:8\nNo such column 'Account__c' on entity 'Gadget__c'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name.",
    hiddenLookupRelationship: "INVALID_FIELD: \nSELECT COUNT() FROM Widget__c WHERE Gadget__r.Account__c != null\n                                    ^\nERROR at Row:1:Column:37\nDidn't understand relationship 'Gadget__r' in field path.",
    hiddenStandardLookup: "INVALID_FIELD: \nSELECT COUNT() FROM Case WHERE Account.Id != null\nERROR at Row:1:Column:32\nDidn't understand relationship 'Account' in field path.",
    hiddenOtherField: "INVALID_FIELD: \nSELECT Id, Region__c FROM Gadget__c\nERROR at Row:1:Column:12\nNo such column 'Region__c' on entity 'Gadget__c'.",
    parentNotCounted: 'Account, above it, was not counted.',
    invalidFieldUnnamed: 'INVALID_FIELD: \nSELECT COUNT(Quantity) FROM OpportunityLineItem',
    // AS jsforce'S MESSAGE CARRIES THEM: NO ERROR CODE BEFORE THE TEXT (#798'S COMMENT)
    standardLookupNoSuchColumn: "No such column 'OpportunityId' on entity 'Order'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name.",
    standardLookupRelationship: "Didn't understand relationship 'Opportunity' in field path. If you are attempting to use a custom relationship, be sure to append the '__r' after the custom relationship name.",
    customLookupNoSuchColumn: "No such column 'Opportunity__c' on entity 'Order'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name.",
    customLookupRelationship: "Didn't understand relationship 'Opportunity__r' in field path. If you are attempting to use a custom relationship, be sure to append the '__r' after the custom relationship name.",
    malformedQuery: "MALFORMED_QUERY: unexpected token: 'WHERE'"
};

describe('RecipeCockpitBranchCountFailureKind.classify', () => {

    it.each([
        ['queryTimeout', 'timeout'],
        ['socketTimeout', 'timeout'],
        ['connectTimeout', 'timeout'],
        ['requestTimedOut', 'timeout'],
        ['insufficientAccess', 'permission'],
        ['unsupportedType', 'permission'],
        ['hiddenLookup', 'permission'],
        ['hiddenLookupRelationship', 'permission'],
        ['hiddenStandardLookup', 'permission'],
        ['hiddenOtherField', 'other'],
        ['parentNotCounted', 'other'],
        ['malformedQuery', 'other']
    ] as const)('sorts the recorded %s text as %s', (recordedName, expectedKind) => {
        expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS[recordedName], ['Account__c', 'Gadget__c', 'AccountId'])).toBe(expectedKind);
    });

    it('takes an INVALID_FIELD as a permission failure only when it names a lookup the count follows', () => {
        expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS.hiddenLookup, ['Account__c'])).toBe('permission');
        expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS.hiddenLookup, ['Owner__c'])).toBe('other');
        expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS.hiddenLookup, [])).toBe('other');
    });

    it('takes an INVALID_FIELD that names no column as other, and matches a lookup with no __c or Id ending by its own name', () => {
        expect(RecipeCockpitBranchCountFailureKind.classify('INVALID_FIELD: something went wrong', ['Account__c'])).toBe('other');
        expect(RecipeCockpitBranchCountFailureKind.classify("INVALID_FIELD: No such column 'Owner' on entity 'Case'.", ['Owner'])).toBe('permission');
    });

    describe('a hidden lookup, named in the org\'s own words with no error code (#798)', () => {

        it.each([
            ['standardLookupNoSuchColumn', ['AccountId', 'OpportunityId'], 'OpportunityId'],
            ['standardLookupRelationship', ['AccountId', 'OpportunityId'], 'OpportunityId'],
            ['customLookupNoSuchColumn', ['Account__c', 'Opportunity__c'], 'Opportunity__c'],
            ['customLookupRelationship', ['Account__c', 'Opportunity__c'], 'Opportunity__c']
        ] as const)('the recorded %s text is a permission failure that names %s as %s', (recordedName, followedLookupFieldApiNames, expectedFieldApiName) => {
            expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS[recordedName], followedLookupFieldApiNames)).toBe('permission');
            expect(RecipeCockpitBranchCountFailureKind.findNamedField(RECORDED_FAILURE_REASONS[recordedName], followedLookupFieldApiNames)).toBe(expectedFieldApiName);
        });

        it('names the field as the caller spells it, from the first part of a path, matched case-insensitively', () => {
            expect(RecipeCockpitBranchCountFailureKind.findNamedField("Didn't understand relationship 'opportunity__R.Account' in field path.", ['Opportunity__c'])).toBe('Opportunity__c');
            expect(RecipeCockpitBranchCountFailureKind.findNamedField(RECORDED_FAILURE_REASONS.hiddenLookup, ['account__c'])).toBe('account__c');
        });

        it('names nothing for a column the count does not follow, or a text that names no column', () => {
            expect(RecipeCockpitBranchCountFailureKind.findNamedField(RECORDED_FAILURE_REASONS.standardLookupRelationship, ['AccountId'])).toBeUndefined();
            expect(RecipeCockpitBranchCountFailureKind.findNamedField(RECORDED_FAILURE_REASONS.customLookupNoSuchColumn, ['OpportunityId'])).toBeUndefined();
            expect(RecipeCockpitBranchCountFailureKind.findNamedField(RECORDED_FAILURE_REASONS.insufficientAccess, ['AccountId'])).toBeUndefined();
            expect(RecipeCockpitBranchCountFailureKind.classify(RECORDED_FAILURE_REASONS.standardLookupRelationship, ['AccountId'])).toBe('other');
        });

    });

    describe('isFieldHidden: a field counted alone and refused (#798)', () => {

        it.each([
            ['standardLookupNoSuchColumn', 'OpportunityId', true],
            ['customLookupNoSuchColumn', 'Opportunity__c', true],
            ['customLookupRelationship', 'Opportunity__c', true],
            ['hiddenOtherField', 'Quantity', true],
            ['malformedQuery', 'Quantity', false],
            ['invalidFieldUnnamed', 'Quantity', true],
            ['customLookupNoSuchColumn', 'Quantity', false]
        ] as const)('the recorded %s text, counting %s, is hidden: %s', (recordedName, fieldApiName, isHidden) => {
            expect(RecipeCockpitBranchCountFailureKind.isFieldHidden(RECORDED_FAILURE_REASONS[recordedName], fieldApiName)).toBe(isHidden);
        });

    });

    it('says a timeout first, though the timed-out query names a lookup', () => {
        expect(RecipeCockpitBranchCountFailureKind.findRule('QUERY_TIMEOUT: INVALID_FIELD Account__c', ['Account__c'])?.name).toBe('queryTimeout');
    });

    it('holds every rule to a name, a kind and a reason, each name once', () => {
        const ruleNames = BRANCH_COUNT_FAILURE_RULES.map(failureRule => failureRule.name);
        expect(new Set(ruleNames).size).toBe(ruleNames.length);
        BRANCH_COUNT_FAILURE_RULES.forEach(failureRule => {
            expect(['timeout', 'permission']).toContain(failureRule.kind);
            expect(failureRule.reason).not.toBe('');
        });
    });

    it('imports nothing, so the panel bundle can import it', () => {
        const ruleSource = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchCountFailureKind.ts'), 'utf-8');
        expect(ruleSource).not.toMatch(/^\s*import\b/m);
    });

});
