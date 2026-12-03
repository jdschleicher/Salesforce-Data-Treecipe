import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

import { ISelfReferenceRequest, ISelfReferenceTarget, RecipeSelfReferenceWriteResult, RecipeSelfReferenceWriter } from '../RecipeSelfReferenceWriter';
import { RecipeCockpitRecipeWriter } from '../RecipeCockpitRecipeWriter';
import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { SnowfakeryRecipeProcessor } from '../../FakerRecipeProcessor/SnowfakeryRecipeProcessor/SnowfakeryRecipeProcessor';
import { CollectionsApiService } from '../../CollectionsApiService/CollectionsApiService';

jest.mock('vscode', () => ({}), { virtual: true });

const testRequiringPyYaml = PythonTestHarness.testRequiringModules('yaml');
const recipeWriterMocksPath = path.join(__dirname, '../../RecipeCockpitService/tests/mocks/recipeWriter');

// A faker-js tree as Generate Treecipe writes it since #733: Account's self-lookup a TODO, no copy
const NESTED_RECIPE = [
    '# Relationship Tree: RelationshipTree_1',
    '',
    '# Account (Parents: Account | Children: Account, Contact, Opportunity)',
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 3',
    '  fields:',
    '    Name: ${{ faker.company.name() }}',
    '    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account',
    '  friends:',
    '    # Contact (Parents: Account | Children: Case)',
    '    - object: Contact',
    '      nickname: Contact_NickName',
    '      count: 2',
    '      fields:',
    '        LastName: ${{ faker.person.lastName() }}',
    '        AccountId: Account_NickName',
    '      friends:',
    '        # Case (Parents: Contact)',
    '        - object: Case',
    '          nickname: Case_NickName',
    '          count: 1',
    '          fields:',
    '            ContactId: Contact_NickName',
    '    # Opportunity (Parents: Account)',
    '    - object: Opportunity',
    '      nickname: Opportunity_NickName',
    '      count: 1',
    '      fields:',
    '        Description: |',
    '          ${{ faker.lorem.paragraph() }}',
    '        AccountId: Account_NickName',
    '',
    '# Lead (Parents: none)',
    '- object: Lead',
    '  nickname: Lead_NickName',
    '  count: 1',
    '  fields:',
    '    LastName: ${{ faker.person.lastName() }}',
    ''
].join('\n');

const CONTACT_COPY_LINES = [
    '        # Contact (Added by the Recipe Cockpit under Account_child_NickName, copied from the Contact under Account_NickName)',
    '        - object: Contact',
    '          nickname: Contact_child_NickName',
    '          count: 2',
    '          fields:',
    '            LastName: ${{ faker.person.lastName() }}',
    '            AccountId: Account_child_NickName'
];

const OPPORTUNITY_COPY_LINES = [
    '        # Opportunity (Added by the Recipe Cockpit under Account_child_NickName, copied from the Opportunity under Account_NickName)',
    '        - object: Opportunity',
    '          nickname: Opportunity_child_NickName',
    '          count: 1',
    '          fields:',
    '            Description: |',
    '              ${{ faker.lorem.paragraph() }}',
    '            AccountId: Account_child_NickName'
];

const ACCOUNT_COPY_LINES = [
    '    # Account (Child iteration of the Account above, through ParentId)',
    '    - object: Account',
    '      nickname: Account_child_NickName',
    '      count: 1',
    '      fields:',
    '        Name: ${{ faker.company.name() }}',
    '        ParentId: Account_NickName'
];

// NESTED_RECIPE WITH THE GIVEN LINES WRITTEN AFTER OPPORTUNITY, THE LAST LINE OF ACCOUNT'S BLOCK
const withLinesAfterOpportunity = (insertedLines: string[]): string => NESTED_RECIPE.replace(
    '        AccountId: Account_NickName\n\n# Lead',
    `        AccountId: Account_NickName\n${insertedLines.join('\n')}\n\n# Lead`
);

const NESTED_TARGET: ISelfReferenceTarget = { layout: 'nested', objectApiName: 'Account', objectNickname: 'Account_NickName', selfLookupFieldApiNames: ['ParentId'] };
const CONTACT_CHOICE = { objectApiName: 'Contact', nickname: 'Contact_NickName', lookupFieldApiNames: ['AccountId'] };
const OPPORTUNITY_CHOICE = { objectApiName: 'Opportunity', nickname: 'Opportunity_NickName', lookupFieldApiNames: ['AccountId'] };
const SAME_STRUCTURE_REQUEST: ISelfReferenceRequest = { ...NESTED_TARGET, friends: [CONTACT_CHOICE, OPPORTUNITY_CHOICE] };

const expectApplied = (writeResult: RecipeSelfReferenceWriteResult): Extract<RecipeSelfReferenceWriteResult, { isApplied: true }> => {
    if ( 'refusal' in writeResult ) {
        throw new Error(writeResult.refusal.message);
    }
    return writeResult;
};

// THE COPY AND ITS FRIENDS OF A READING; WHAT THE COPY COULD CARRY (friendSources) HAS ITS OWN TEST
const readCopyAndFriends = (recipeText: string, target: ISelfReferenceTarget): unknown => {
    const readResult = RecipeSelfReferenceWriter.readSelfReference(recipeText, target);
    if ( 'refusal' in readResult ) {
        return readResult;
    }
    const { copyNickname, friends } = readResult.selfReference;
    return { isRead: true, selfReference: { ...( copyNickname !== undefined ? { copyNickname: copyNickname } : {} ), friends: friends } };
};

const expectRefusal = (writeResult: RecipeSelfReferenceWriteResult, reason: string): void => {
    expect(writeResult.isApplied).toBe(false);
    expect('refusal' in writeResult ? writeResult.refusal.reason : undefined).toBe(reason);
};

describe('RecipeSelfReferenceWriter, faker-js (nested) layout (#733)', () => {

    test('set up with the same structure writes the copy as the last friend, every friend of the occurrence under it, wired to it', () => {

        const setUpResult = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST));

        expect(setUpResult.recipeText).toBe(withLinesAfterOpportunity([
            ...ACCOUNT_COPY_LINES,
            '      friends:',
            ...CONTACT_COPY_LINES,
            ...OPPORTUNITY_COPY_LINES
        ]));
        expect(setUpResult.copyNickname).toBe('Account_child_NickName');
        expect(setUpResult.addedFriendNicknames).toEqual(['Contact_child_NickName', 'Opportunity_child_NickName']);

        // ONE LEVEL DEEP: CASE STAYS UNDER THE ORIGINAL CONTACT ONLY
        const recipeEntries = yaml.load(setUpResult.recipeText) as Array<Record<string, any>>;
        const copyEntry = recipeEntries[0].friends[2];
        expect([copyEntry.object, copyEntry.nickname, copyEntry.fields.ParentId]).toEqual(['Account', 'Account_child_NickName', 'Account_NickName']);
        expect(copyEntry.friends.map((friend: Record<string, any>) => [friend.nickname, friend.fields.AccountId, friend.friends])).toEqual([
            ['Contact_child_NickName', 'Account_child_NickName', undefined],
            ['Opportunity_child_NickName', 'Account_child_NickName', undefined]
        ]);

    });

    test('set up with chosen friends writes only those', () => {

        const setUpResult = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [OPPORTUNITY_CHOICE] }));

        expect(setUpResult.recipeText).toBe(withLinesAfterOpportunity([...ACCOUNT_COPY_LINES, '      friends:', ...OPPORTUNITY_COPY_LINES]));

    });

    test('set up with no friends writes the copy alone, and an occurrence with no friends: block gets one', () => {

        const leadRecipe = NESTED_RECIPE.replace('# Lead (Parents: none)', '# Lead (Parents: Lead)')
            .replace(/(  nickname: Lead_NickName\n  count: 1\n  fields:\n    LastName: .*)\n$/, '$1\n    MasterRecordId: ### TODO -- REFERENCE ID REQUIRED\n');

        const setUpResult = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(leadRecipe, {
            layout: 'nested', objectApiName: 'Lead', objectNickname: 'Lead_NickName', selfLookupFieldApiNames: ['MasterRecordId'], friends: []
        }));

        expect(setUpResult.recipeText).toBe(`${leadRecipe}${[
            '  friends:',
            '    # Lead (Child iteration of the Lead above, through MasterRecordId)',
            '    - object: Lead',
            '      nickname: Lead_child_NickName',
            '      count: 1',
            '      fields:',
            '        LastName: ${{ faker.person.lastName() }}',
            '        MasterRecordId: Lead_NickName',
            ''
        ].join('\n')}`);

    });

    test('an empty friends: line the person wrote is kept when the copy is removed', () => {

        const leadRecipe = NESTED_RECIPE.replace(/(  nickname: Lead_NickName\n  count: 1\n  fields:\n    LastName: .*)\n$/, '$1\n    MasterRecordId: ### TODO -- REFERENCE ID REQUIRED\n  friends:\n    # nothing yet\n');
        const leadTarget: ISelfReferenceTarget = { layout: 'nested', objectApiName: 'Lead', objectNickname: 'Lead_NickName', selfLookupFieldApiNames: ['MasterRecordId'] };

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(leadRecipe, { ...leadTarget, friends: [] })).recipeText;

        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, leadTarget)).recipeText).toBe(leadRecipe);

    });

    test('remove takes the copy and everything nested under it back out, byte for byte', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
        const removeResult = expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, NESTED_TARGET));

        expect(removeResult.recipeText).toBe(NESTED_RECIPE);
        expect(removeResult.removedFriendNicknames).toEqual(['Contact_child_NickName', 'Opportunity_child_NickName']);

    });

    test.each([
        ['LF', '\n'],
        ['CRLF', '\r\n']
    ])('set up then remove gives the file back with every line ending kept (%s)', (_endingName, lineEnding) => {

        const recipeText = NESTED_RECIPE.replace(/\n/g, lineEnding);
        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, SAME_STRUCTURE_REQUEST)).recipeText;

        expect(setUpText.replace(/\r\n/g, '').includes('\n')).toBe(lineEnding === '\n');
        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, NESTED_TARGET)).recipeText).toBe(recipeText);

    });

    test('mixed line endings: the new lines take the ending of the line they follow, and remove restores each line\'s own', () => {

        const recipeText = NESTED_RECIPE.replace('        AccountId: Account_NickName\n\n# Lead', '        AccountId: Account_NickName\r\n\n# Lead');
        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, SAME_STRUCTURE_REQUEST)).recipeText;

        expect(setUpText).toContain('    # Account (Child iteration of the Account above, through ParentId)\r\n');
        expect(setUpText).toContain('            AccountId: Account_child_NickName\r\n\n# Lead');
        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, NESTED_TARGET)).recipeText).toBe(recipeText);

    });

    test('an occurrence at the end of a file with no final newline: set up then remove leaves the newline missing', () => {

        const recipeText = NESTED_RECIPE.slice(0, NESTED_RECIPE.indexOf('\n# Lead'));
        expect(recipeText.endsWith('AccountId: Account_NickName\n')).toBe(true);
        const withoutFinalNewline = recipeText.slice(0, -1);

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(withoutFinalNewline, SAME_STRUCTURE_REQUEST)).recipeText;

        expect(setUpText.endsWith('            AccountId: Account_child_NickName')).toBe(true);
        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, NESTED_TARGET)).recipeText).toBe(withoutFinalNewline);

    });

    test('read tells what the copy could carry: each other block told apart by one nickname, its one-line fields and the ones that hold the object\'s nickname', () => {

        const readResult = RecipeSelfReferenceWriter.readSelfReference(NESTED_RECIPE, NESTED_TARGET);

        expect('refusal' in readResult ? [] : readResult.selfReference.friendSources).toEqual([
            { objectApiName: 'Contact', nickname: 'Contact_NickName', oneLineFieldApiNames: ['LastName', 'AccountId'], fieldApiNamesHoldingObjectNickname: ['AccountId'] },
            { objectApiName: 'Opportunity', nickname: 'Opportunity_NickName', oneLineFieldApiNames: ['AccountId'], fieldApiNamesHoldingObjectNickname: ['AccountId'] }
        ]);

    });

    test('a recipe scanned once reads every target as its text does, with no second scan', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
        const scannedRecipe = RecipeSelfReferenceWriter.scanRecipe(setUpText);
        const scanRecipeObjectsSpy = jest.spyOn(RecipeCockpitRecipeWriter, 'scanRecipeObjects');

        const firstReading = RecipeSelfReferenceWriter.readSelfReference(scannedRecipe, NESTED_TARGET);
        const secondReading = RecipeSelfReferenceWriter.readSelfReference(scannedRecipe, NESTED_TARGET);

        expect(scanRecipeObjectsSpy).not.toHaveBeenCalled();
        expect(firstReading).toEqual(RecipeSelfReferenceWriter.readSelfReference(setUpText, NESTED_TARGET));
        expect(secondReading).toEqual(firstReading);

    });

    test('read tells the copy and the friends it carries, each by the occurrence it was copied from', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [OPPORTUNITY_CHOICE] })).recipeText;

        expect(readCopyAndFriends(NESTED_RECIPE, NESTED_TARGET)).toEqual({ isRead: true, selfReference: { friends: [] } });
        expect(readCopyAndFriends(setUpText, NESTED_TARGET)).toEqual({
            isRead: true,
            selfReference: {
                copyNickname: 'Account_child_NickName',
                friends: [{ objectApiName: 'Opportunity', nickname: 'Opportunity_child_NickName', sourceNickname: 'Opportunity_NickName' }]
            }
        });

    });

    test('edit adds and removes friends under the copy, and leaves the copy\'s lines and every friend kept as they were', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;

        const onlyOpportunity = expectApplied(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...NESTED_TARGET, friends: [OPPORTUNITY_CHOICE] }));
        expect(onlyOpportunity.recipeText).toBe(withLinesAfterOpportunity([...ACCOUNT_COPY_LINES, '      friends:', ...OPPORTUNITY_COPY_LINES]));
        expect([onlyOpportunity.addedFriendNicknames, onlyOpportunity.removedFriendNicknames]).toEqual([[], ['Contact_child_NickName']]);

        // CONTACT COMES BACK AFTER THE KEPT OPPORTUNITY, WHOSE LINES ARE UNTOUCHED
        const contactBack = expectApplied(RecipeSelfReferenceWriter.editSelfReference(onlyOpportunity.recipeText, SAME_STRUCTURE_REQUEST));
        expect(contactBack.recipeText).toBe(withLinesAfterOpportunity([...ACCOUNT_COPY_LINES, '      friends:', ...OPPORTUNITY_COPY_LINES, ...CONTACT_COPY_LINES]));
        expect(contactBack.addedFriendNicknames).toEqual(['Contact_child_NickName']);

    });

    test('an edit to no friends removes the copy\'s friends: line too, and an edit that changes nothing writes nothing', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
        const noFriends = expectApplied(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...NESTED_TARGET, friends: [] }));

        expect(noFriends.recipeText).toBe(withLinesAfterOpportunity(ACCOUNT_COPY_LINES));
        expect(noFriends.recipeText).toBe(expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [] })).recipeText);

        const unchanged = expectApplied(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...SAME_STRUCTURE_REQUEST, friends: [OPPORTUNITY_CHOICE, CONTACT_CHOICE] }));
        expect(unchanged.recipeText).toBe(setUpText);
        expect([unchanged.addedFriendNicknames, unchanged.removedFriendNicknames]).toEqual([[], []]);

    });

    test('each friend copy takes a nickname no other occurrence holds', () => {

        const recipeText = NESTED_RECIPE.replace('  nickname: Lead_NickName', '  nickname: Contact_child_NickName');
        const setUpResult = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, SAME_STRUCTURE_REQUEST));

        expect(setUpResult.addedFriendNicknames).toEqual(['Contact_child_NickName_2', 'Opportunity_child_NickName']);
        expect(setUpResult.recipeText).toContain('            AccountId: Account_child_NickName\n');

    });

    test('a recipe written before #733 is read, edited and removed: its generated copy and a #197 friend under it', () => {

        const fixtureText = fs.readFileSync(path.join(recipeWriterMocksPath, 'recipe-fakerjs-selfLookupFriends--RelationshipTree_1.yml'), 'utf-8');
        const withAddedFriend = RecipeCockpitRecipeWriter.insertFriend(fixtureText, 'Account', 'Account_child_NickName', 'Opportunity');
        if ( 'refusal' in withAddedFriend ) {
            throw new Error(withAddedFriend.refusal.message);
        }

        expect(readCopyAndFriends(withAddedFriend.recipeText, NESTED_TARGET)).toEqual({
            isRead: true,
            selfReference: {
                copyNickname: 'Account_child_NickName',
                friends: [{ objectApiName: 'Opportunity', nickname: 'Opportunity_child_NickName', sourceNickname: 'Opportunity_NickName' }]
            }
        });

        const withContact = expectApplied(RecipeSelfReferenceWriter.editSelfReference(withAddedFriend.recipeText, { ...NESTED_TARGET, friends: [OPPORTUNITY_CHOICE, CONTACT_CHOICE] }));
        expect(withContact.addedFriendNicknames).toEqual(['Contact_child_NickName']);
        expect(withContact.recipeText.startsWith(withAddedFriend.recipeText.slice(0, withAddedFriend.recipeText.indexOf('\n# Lead')))).toBe(true);

        expect(expectApplied(RecipeSelfReferenceWriter.editSelfReference(withContact.recipeText, { ...NESTED_TARGET, friends: [] })).recipeText).toBe(fixtureText);
        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(withContact.recipeText, NESTED_TARGET)).recipeText)
            .toBe(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(fixtureText, NESTED_TARGET)).recipeText);

    });

    describe('refuses, and writes nothing, when', () => {

        test('a self-reference already exists at set up', () => {
            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(setUpText, SAME_STRUCTURE_REQUEST), 'self-reference-already-exists');
        });

        test('edit or remove is asked of a copy the recipe no longer holds', () => {
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST), 'self-reference-not-found');
            expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(NESTED_RECIPE, NESTED_TARGET), 'self-reference-not-found');
        });

        test('the self-lookup field is gone from the recipe, or from the metadata', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE.replace('    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account\n', ''), SAME_STRUCTURE_REQUEST), 'self-lookup-field-not-found');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, selfLookupFieldApiNames: [] }), 'self-lookup-field-not-found');
        });

        test('the object or a chosen friend is gone, or a nickname is no longer held by one occurrence', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, objectNickname: 'Account_Gone_NickName' }), 'object-not-found');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, nickname: 'Contact_Gone_NickName' }] }), 'friend-not-found');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, objectApiName: 'Case', nickname: 'Case_NickName' }] }), 'friend-not-found');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE.replace('  nickname: Lead_NickName', '  nickname: Account_NickName').replace('- object: Lead', '- object: Account'), SAME_STRUCTURE_REQUEST), 'duplicate-object');
        });

        test('a name is not an api name, or a friend is chosen twice', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, objectApiName: 'Account\n- object: Pwned__c' }), 'invalid-object-api-name');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, objectNickname: 'Account NickName' }), 'invalid-object-nickname');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, selfLookupFieldApiNames: ['Parent Id'] }), 'invalid-field-api-name');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, lookupFieldApiNames: ['Account Id'] }] }), 'invalid-field-api-name');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [CONTACT_CHOICE, CONTACT_CHOICE] }), 'duplicate-friend');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...SAME_STRUCTURE_REQUEST, layout: 'sideways' as 'nested' }), 'unsupported-self-reference-layout');
        });

        test('a chosen friend has no lookup to the object to point at the copy', () => {
            const recipeText = NESTED_RECIPE.replace('        AccountId: Account_NickName\n\n# Lead', '        AccountId: ### TODO -- someone else\n\n# Lead');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, { ...NESTED_TARGET, friends: [{ ...OPPORTUNITY_CHOICE, lookupFieldApiNames: [] }] }), 'unsupported-friend-layout');
        });

        test('a block to copy holds a line break inside a line', () => {
            const recipeText = NESTED_RECIPE.replace('          ${{ faker.lorem.paragraph() }}', '          ${{ faker.lorem.paragraph() }}\u2028- object: Pwned__c');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, SAME_STRUCTURE_REQUEST), 'unsupported-self-reference-layout');
        });

        test('the occurrence\'s block does not end with its friends: block, so the copy would not read back as its friend', () => {
            const recipeText = NESTED_RECIPE.replace('        AccountId: Account_NickName\n\n# Lead', '        AccountId: Account_NickName\n  count: 3\n\n# Lead');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, SAME_STRUCTURE_REQUEST), 'unsupported-self-reference-layout');
        });

        test('read, edit or remove is asked of an object the recipe does not hold', () => {
            const goneTarget = { ...NESTED_TARGET, objectNickname: 'Account_Gone_NickName' };
            expect(RecipeSelfReferenceWriter.readSelfReference(NESTED_RECIPE, goneTarget)).toMatchObject({ isRead: false, refusal: { reason: 'object-not-found' } });
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(NESTED_RECIPE, { ...goneTarget, friends: [] }), 'object-not-found');
            expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(NESTED_RECIPE, goneTarget), 'object-not-found');
        });

        test('a chosen friend\'s names are not names, or the friends are not a list', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, objectApiName: '1Contact' }] }), 'invalid-friend-object-api-name');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, nickname: 'Contact NickName' }] }), 'invalid-object-nickname');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: 'Contact' as unknown as [] }), 'invalid-friend-object-api-name');
            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...NESTED_TARGET, friends: [{ ...CONTACT_CHOICE, nickname: 'Contact_Gone_NickName' }] }), 'friend-not-found');
        });

        test('the occurrence or the copy has two friends: lines, the recipe holds two copies, or the copy has no nickname line', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE.replace('        AccountId: Account_NickName\n\n# Lead', '        AccountId: Account_NickName\n  friends:\n\n# Lead'), SAME_STRUCTURE_REQUEST), 'unsupported-self-reference-layout');

            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
            const twoCopies = withLinesAfterOpportunity([...ACCOUNT_COPY_LINES, ...ACCOUNT_COPY_LINES.map(copyLine => copyLine.replace('Account_child_NickName', 'Account_child_NickName_2'))]);
            expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(twoCopies, NESTED_TARGET), 'unsupported-self-reference-layout');
            expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(setUpText.replace('      nickname: Account_child_NickName\n', ''), NESTED_TARGET), 'unsupported-self-reference-layout');
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(setUpText.replace('      friends:\n        # Contact', '      friends:\n      friends:\n        # Contact'), { ...NESTED_TARGET, friends: [] }), 'unsupported-self-reference-layout');
        });

        test('the object\'s own block holds a line break inside a line', () => {
            const recipeText = NESTED_RECIPE.replace('    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account\n', '    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account\n    Description: |\n      one\u2028two\n');
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, { ...SAME_STRUCTURE_REQUEST, friends: [] }), 'unsupported-self-reference-layout');
        });

        test('a friend entry is not an object', () => {
            expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, { ...NESTED_TARGET, friends: [null as unknown as typeof CONTACT_CHOICE] }), 'invalid-friend-object-api-name');
        });

        test('an object kept outside the copy points at the copy or at a friend being removed', () => {
            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
            const leadWired = setUpText.replace('  nickname: Lead_NickName\n  count: 1\n  fields:\n', '  nickname: Lead_NickName\n  count: 1\n  fields:\n    Opportunity__c: Opportunity_child_NickName\n');
            expect(leadWired).not.toBe(setUpText);
            expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(leadWired, NESTED_TARGET), 'unsupported-self-reference-layout');
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(leadWired, { ...NESTED_TARGET, friends: [CONTACT_CHOICE] }), 'unsupported-self-reference-layout');
            expect(expectApplied(RecipeSelfReferenceWriter.editSelfReference(leadWired, { ...NESTED_TARGET, friends: [OPPORTUNITY_CHOICE] })).removedFriendNicknames).toEqual(['Contact_child_NickName']);
        });

        test('a friend under the copy was copied from no occurrence the recipe still holds', () => {
            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(NESTED_RECIPE, SAME_STRUCTURE_REQUEST)).recipeText;
            const renamedText = setUpText.replace('          nickname: Contact_child_NickName', '          nickname: Someone_Else_NickName');
            expectRefusal(RecipeSelfReferenceWriter.editSelfReference(renamedText, { ...NESTED_TARGET, friends: [] }), 'unsupported-self-reference-layout');
        });

    });

});

// A snowfakery tree as Generate Treecipe writes it: flat, every lookup a TODO
const FLAT_RECIPE = [
    '# Relationship Tree: RelationshipTree_1',
    '# Objects must be processed in this order for proper lookup resolution',
    '',
    '# Level 0 - Account',
    '# Account (Children: Account, Contact)',
    '',
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 2',
    '  fields:',
    '    Name: ${{fake.company}}',
    '    ParentId: ### TODO -- REFERENCE ID REQUIRED',
    '',
    '# Level 1 - Contact',
    '# Contact (Parents: Account)',
    '',
    '- object: Contact',
    '  nickname: Contact_NickName',
    '  count: 1',
    '  fields:',
    '    LastName: ${{fake.last_name}}',
    '    AccountId: ### TODO -- REFERENCE ID REQUIRED',
    ''
].join('\n');

const FLAT_TARGET: ISelfReferenceTarget = { ...NESTED_TARGET, layout: 'flat' };
const FLAT_REQUEST: ISelfReferenceRequest = { ...FLAT_TARGET, friends: [CONTACT_CHOICE] };

const FLAT_COPY_BLOCK_LINES = [
    '',
    '# Account (Child iteration of the Account above, through ParentId)',
    '',
    '- object: Account',
    '  nickname: Account_child_NickName',
    '  count: 1',
    '  fields:',
    '    Name: ${{fake.company}}',
    '    ParentId: Account_NickName'
];

const FLAT_CONTACT_BLOCK_LINES = [
    '',
    '# Contact (Added by the Recipe Cockpit under Account_child_NickName, copied from Contact_NickName)',
    '',
    '- object: Contact',
    '  nickname: Contact_child_NickName',
    '  count: 1',
    '  fields:',
    '    LastName: ${{fake.last_name}}',
    '    AccountId: Account_child_NickName'
];

const withLinesAfterFlatAccount = (insertedLines: string[]): string => FLAT_RECIPE.replace(
    '    ParentId: ### TODO -- REFERENCE ID REQUIRED\n',
    `    ParentId: ### TODO -- REFERENCE ID REQUIRED\n${insertedLines.join('\n')}\n`
);

// FLAT_RECIPE WITH THE COPY AFTER ACCOUNT AND CONTACT'S COPY AFTER CONTACT, THE LAST BLOCK OF THE FILE
const FLAT_RECIPE_WITH_CONTACT_COPY = withLinesAfterFlatAccount(FLAT_COPY_BLOCK_LINES).replace(
    /( {4}AccountId: ### TODO -- REFERENCE ID REQUIRED\n)$/,
    `$1${FLAT_CONTACT_BLOCK_LINES.join('\n')}\n`
);

describe('RecipeSelfReferenceWriter, snowfakery (flat) layout (#733)', () => {

    test('set up writes the copy right after the object\'s block and each chosen friend right after the block it was copied from, wired by nickname', () => {

        const setUpResult = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST));

        expect(setUpResult.recipeText).toBe(FLAT_RECIPE_WITH_CONTACT_COPY);
        // THE BLOCK GENERATE TREECIPE WROTE STAYS THE FIRST OF ITS OBJECT, SO THE COCKPIT'S CARD DRAWS IT AND NOT THE COPY
        expect(setUpResult.recipeText.indexOf('nickname: Contact_NickName')).toBeLessThan(setUpResult.recipeText.indexOf('nickname: Contact_child_NickName'));
        expect(readCopyAndFriends(setUpResult.recipeText, FLAT_TARGET)).toEqual({
            isRead: true,
            selfReference: {
                copyNickname: 'Account_child_NickName',
                friends: [{ objectApiName: 'Contact', nickname: 'Contact_child_NickName', sourceNickname: 'Contact_NickName' }]
            }
        });

    });

    test('remove gives the file back byte for byte, with LF or CRLF', () => {

        [FLAT_RECIPE, FLAT_RECIPE.replace(/\n/g, '\r\n')].forEach(recipeText => {
            const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, FLAT_REQUEST)).recipeText;
            expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, FLAT_TARGET)).recipeText).toBe(recipeText);
        });

    });

    test('a friend written above the object gets its copy right after the self-reference copy, below the nickname it points at; remove gives the file back', () => {

        const contactFirstRecipe = [
            '- object: Contact',
            '  nickname: Contact_NickName',
            '  count: 1',
            '  fields:',
            '    LastName: ${{fake.last_name}}',
            '    AccountId: ### TODO -- REFERENCE ID REQUIRED',
            '',
            '- object: Account',
            '  nickname: Account_NickName',
            '  count: 2',
            '  fields:',
            '    Name: ${{fake.company}}',
            '    ParentId: ### TODO -- REFERENCE ID REQUIRED',
            ''
        ].join('\n');

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(contactFirstRecipe, FLAT_REQUEST)).recipeText;

        expect(setUpText).toBe(contactFirstRecipe.replace(/\n$/, `\n${[...FLAT_COPY_BLOCK_LINES, ...FLAT_CONTACT_BLOCK_LINES].join('\n')}\n`));
        expect(expectApplied(RecipeSelfReferenceWriter.removeSelfReference(setUpText, FLAT_TARGET)).recipeText).toBe(contactFirstRecipe);

        // AN EDIT PUTS IT IN THE SAME PLACE
        const withoutContact = expectApplied(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...FLAT_TARGET, friends: [] })).recipeText;
        expect(expectApplied(RecipeSelfReferenceWriter.editSelfReference(withoutContact, FLAT_REQUEST)).recipeText).toBe(setUpText);

    });

    test('edit removes a friend\'s block and adds one after the block it is copied from, leaving the copy\'s lines as they were', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST)).recipeText;
        const withoutContact = expectApplied(RecipeSelfReferenceWriter.editSelfReference(setUpText, { ...FLAT_TARGET, friends: [] }));

        expect(withoutContact.recipeText).toBe(withLinesAfterFlatAccount(FLAT_COPY_BLOCK_LINES));
        expect(expectApplied(RecipeSelfReferenceWriter.editSelfReference(withoutContact.recipeText, FLAT_REQUEST)).recipeText).toBe(setUpText);

    });

    test('a copy already set up is refused, and remove of one the recipe no longer holds is refused', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST)).recipeText;

        expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(setUpText, FLAT_REQUEST), 'self-reference-already-exists');
        expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(FLAT_RECIPE, FLAT_TARGET), 'self-reference-not-found');

    });

    test('a friend with no lookup to the object named, and no field holding its nickname, is refused', () => {

        expectRefusal(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, { ...FLAT_TARGET, friends: [{ ...CONTACT_CHOICE, lookupFieldApiNames: [] }] }), 'unsupported-friend-layout');

    });

    test('a block the person wrote that points at the copy is not taken for a friend: Remove refuses rather than delete it', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, { ...FLAT_TARGET, friends: [] })).recipeText;
        const wiredToCopy = setUpText.replace('    AccountId: ### TODO -- REFERENCE ID REQUIRED', '    AccountId: Account_child_NickName');

        expect(readCopyAndFriends(wiredToCopy, FLAT_TARGET)).toEqual({ isRead: true, selfReference: { copyNickname: 'Account_child_NickName', friends: [] } });
        const removeResult = RecipeSelfReferenceWriter.removeSelfReference(wiredToCopy, FLAT_TARGET);
        expectRefusal(removeResult, 'unsupported-self-reference-layout');
        expect('refusal' in removeResult ? removeResult.refusal.message : '').toContain('Contact (Contact_NickName).AccountId points at Account_child_NickName');

    });

    test('another block of the object whose self-lookup the person set to the occurrence is not a copy', () => {

        const partnerBlock = FLAT_RECIPE.replace('# Level 1 - Contact', [
            '- object: Account',
            '  nickname: Account_Partner_NickName',
            '  count: 1',
            '  fields:',
            '    Name: ${{fake.company}}',
            '    ParentId: Account_NickName',
            '',
            '# Level 1 - Contact'
        ].join('\n'));

        expect(readCopyAndFriends(partnerBlock, FLAT_TARGET)).toEqual({ isRead: true, selfReference: { friends: [] } });
        expectRefusal(RecipeSelfReferenceWriter.removeSelfReference(partnerBlock, FLAT_TARGET), 'self-reference-not-found');

    });

    test('a comment the person added above the copy stays when it is removed', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST)).recipeText;
        const withNote = setUpText.replace('\n# Account (Child iteration', '\n# USER NOTE: keep this\n\n# Account (Child iteration');

        const removeResult = expectApplied(RecipeSelfReferenceWriter.removeSelfReference(withNote, FLAT_TARGET));

        expect(removeResult.recipeText).toContain('# USER NOTE: keep this');
        expect(removeResult.recipeText).not.toContain('_child_NickName');

    });

    testRequiringPyYaml('the written file loads with PyYAML exactly as js-yaml loads it', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST)).recipeText;

        expect(PythonTestHarness.loadWithPyYaml([setUpText])).toEqual([yaml.load(setUpText)]);

    });

    /*
        snowfakery writes each nickname field as the string it holds and gives every record the
        referenceId <Object>_Reference_<id>__<nickname>; the insert resolves a field that IS a
        nickname to the first record holding it. These rows are what snowfakery writes for the
        recipe above, with the bare nickname values the recipe holds.
    */
    test('once generated and inserted, the copy\'s self-lookup is a parent Account and the copied Contact\'s lookup is the copy', () => {

        const setUpText = expectApplied(RecipeSelfReferenceWriter.setUpSelfReference(FLAT_RECIPE, FLAT_REQUEST)).recipeText;
        const loadedEntries = yaml.load(setUpText) as Array<Record<string, any>>;
        expect(loadedEntries.map(entry => [entry.object, entry.nickname, entry.object === 'Account' ? entry.fields.ParentId : entry.fields.AccountId])).toEqual([
            ['Account', 'Account_NickName', null],
            ['Account', 'Account_child_NickName', 'Account_NickName'],
            ['Contact', 'Contact_NickName', null],
            ['Contact', 'Contact_child_NickName', 'Account_child_NickName']
        ]);

        const snowfakeryRows = [
            { _table: 'Account', id: 1, nickname: 'Account_NickName', Name: 'Top One', ParentId: null },
            { _table: 'Account', id: 2, nickname: 'Account_NickName', Name: 'Top Two', ParentId: null },
            { _table: 'Account', id: 3, nickname: 'Account_child_NickName', Name: 'Child', ParentId: 'Account_NickName' },
            { _table: 'Contact', id: 1, nickname: 'Contact_child_NickName', LastName: 'Copied', AccountId: 'Account_child_NickName' },
            { _table: 'Contact', id: 2, nickname: 'Contact_NickName', LastName: 'Original', AccountId: null }
        ];
        const collectionsByObject = new SnowfakeryRecipeProcessor().transformFakerJsonDataToCollectionApiFormattedFilesBySObject(JSON.stringify(snowfakeryRows));

        let referenceIdToOrgId: Record<string, string> = {};
        const insertedRecordsByObject: Record<string, Record<string, unknown>[]> = {};
        let insertedRecordCount = 0;

        ['Account', 'Contact'].forEach(objectApiName => {
            insertedRecordsByObject[objectApiName] = [];
            const fileRecords = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(JSON.stringify(collectionsByObject.get(objectApiName)), referenceIdToOrgId)).records;
            CollectionsApiService.partitionRecordsIntoInsertRounds(fileRecords).forEach(insertRound => {
                const resolvedRecords = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(JSON.stringify({ records: insertRound }), referenceIdToOrgId)).records;
                const fakeInsertResults = resolvedRecords.map(() => ({ id: `ID${insertedRecordCount++}`, success: true }));
                referenceIdToOrgId = CollectionsApiService.updateReferenceIdMapWithCreatedRecords(referenceIdToOrgId, fakeInsertResults, resolvedRecords);
                resolvedRecords.forEach((resolvedRecord: Record<string, unknown>, recordIndex: number) => insertedRecordsByObject[objectApiName].push({ ...resolvedRecord, Id: fakeInsertResults[recordIndex].id }));
            });
        });

        // PARENTS ARE INSERTED BEFORE THE COPY THAT NAMES THEM, AND THE COPY BEFORE ITS FRIEND
        expect(insertedRecordsByObject['Account'].map(account => [account.Name, account.Id, account.ParentId])).toEqual([
            ['Top One', 'ID0', null],
            ['Top Two', 'ID1', null],
            ['Child', 'ID2', 'ID0']
        ]);
        expect(insertedRecordsByObject['Contact'].map(contact => [contact.LastName, contact.AccountId])).toEqual([
            ['Copied', 'ID2'],
            ['Original', null]
        ]);

    });

});
