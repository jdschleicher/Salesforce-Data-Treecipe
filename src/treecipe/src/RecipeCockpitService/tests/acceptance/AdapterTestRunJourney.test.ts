jest.mock('vscode', () => require('./RecipeCockpitJourneyFakes').journeyVscodeModule, { virtual: true });
jest.mock('@salesforce/core', () => require('./RecipeCockpitJourneyFakes').journeySalesforceCoreModule);

import { RecipeCockpitService } from '../../RecipeCockpitService';
import { SalesforceOrgService } from '../../../SalesforceOrgService/SalesforceOrgService';
import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import { ACCOUNT_COUNT, ACCOUNT_IDS, INSERT_ATTEMPTS_FOLDER, chooseParent, openAdapterJourney, writesSent } from './AdapterWorkspace';
import { expectEqual, readWorkspaceFile } from './TreecipeTabWorkspace';

/*
    #860's journeys: a Test run inserts one record of the object and of each object it needs first,
    leaves them in the org for Delete test records, and leaves the counts, the preview and the data
    sets alone. Each runs the real host and panel against the journey's fake org.
*/

const ORG_LABEL = 'qa · qa@example.com.qa';
const TEST_RUN_NOTIFICATION = /^Test run: /;
const ORG_WRITE_CALL = /^connection\.sobject\(.+\)\.(update|insert|create|delete)$/;

const confirmationOnScreen = (journey: RecipeCockpitJourney) => {
    const screen = journey.screen();
    const [confirmation] = [...screen.findAll('dialog'), ...screen.findAll('alertdialog')];
    return { title: confirmation?.name, lines: confirmation ? screen.lines(confirmation) : [] };
};
// A NOTIFICATION ESCAPES PUNCTUATION VS CODE WOULD READ AS MARKDOWN (\\u005b FOR [): READ BACK AS THE PERSON SEES IT
const unescaped = (notificationText: string | undefined) => ( notificationText ?? '' ).replace(/\\u([0-9a-f]{4})/g, (_escape, codePoint: string) => String.fromCharCode(parseInt(codePoint, 16)));
const buttonsNamed = (journey: RecipeCockpitJourney, namePattern: RegExp) => journey.screen().findAll('button').filter(button => namePattern.test(button.name));
const resultsOf = (journey: RecipeCockpitJourney, objectApiName: string) => {
    const resultsPaths = [...new Set(journey.fileChanges.filter(fileChange => fileChange.relativePath.startsWith(`${INSERT_ATTEMPTS_FOLDER}/`) && fileChange.relativePath.endsWith(`-${objectApiName}-insert-results.json`)).map(fileChange => fileChange.relativePath))];
    expectEqual(resultsPaths.length, 1, `The ${objectApiName} results files written`);
    return JSON.parse(readWorkspaceFile(journey, resultsPaths[0]));
};
const adaptedDataSetFiles = (journey: RecipeCockpitJourney) => journey.fileChanges.filter(fileChange => fileChange.relativePath.startsWith('treecipe/FakeDataSets/')).map(fileChange => fileChange.relativePath);

// A LOAD THAT READS NO Contact, SO Visit__c NEEDS A Contact CREATED FIRST (#751), AND ITS GENERATE VIEW OPEN
async function openVisitGenerateView(journey: RecipeCockpitJourney): Promise<void> {
    const adapterLoadAnswer = journey.org.queryAnswer;
    journey.org.queryAnswer = (username, soql) => /\bFROM Contact\b/.test(soql) && !/\bCreatedById\b/.test(soql) ? { totalSize: 0, done: true, records: [] } : adapterLoadAnswer(username, soql);
    await chooseParent(journey);
    await journey.click('button', 'Load records');
    await journey.click('button', 'Generate new records of Visit__c');
}

async function testRunVisit(journey: RecipeCockpitJourney): Promise<void> {
    await journey.click('button', 'Test run of Visit__c');
    await journey.waitForConfirmation();
    await journey.answerConfirmation('Test run');
    await journey.waitForNotification(TEST_RUN_NOTIFICATION, 0);
}

describe('Recipe Cockpit journeys: the Treecipe Adapter\'s Test run (#860)', () => {

    let journey: RecipeCockpitJourney | undefined;

    afterEach(async () => {
        await journey?.close();
        journey = undefined;
    });

    test('test run, success, delete: one Contact then one Visit__c go in whatever the count boxes say, the notification names both, and Delete test records deletes them children first', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await journey.type('Visit__c records per new Contact record', '50');

        await journey.click('button', 'Test run of Visit__c');
        await journey.waitForConfirmation();
        await journey.step('one confirmation names one record of each object and the sandbox, and nothing is sent before it is answered', () => {
            const confirmation = confirmationOnScreen(journey!);
            expectEqual(confirmation.title, `Insert 2 test records into ${ORG_LABEL}?`, 'The confirmation');
            expectEqual(['"1 Contact record"', '"1 Visit__c record"'].every(recordLine => confirmation.lines.some(line => line.endsWith(recordLine))), true, `The confirmation lists one record of each object: ${JSON.stringify(confirmation.lines.slice(0, 8))}`);
            expectEqual(writesSent(journey!, 'insert'), [], 'Inserts before the confirmation is answered');
        });
        await journey.answerConfirmation('Test run');
        await journey.waitForNotification(TEST_RUN_NOTIFICATION, 0);

        await journey.step('one Contact under the first loaded Account, then one Visit__c under the Id the org gave it, all-or-none; nothing deleted, no data set written', () => {
            const inserts = writesSent(journey!, 'insert');
            expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), [['Contact', 1], ['Visit__c', 1]], 'The insert requests, parents first');
            expectEqual(inserts.every(insert => JSON.stringify(insert.options) === JSON.stringify({ allowRecursive: false, allOrNone: true })), true, 'Every request is all-or-none');
            expectEqual((inserts[0].records[0] as Record<string, unknown>).AccountId, ACCOUNT_IDS[0], 'The parent of the test Contact');
            const [contactId] = resultsOf(journey!, 'Contact').insertedRecordIds as string[];
            expectEqual(Object.values(inserts[1].records[0] as Record<string, unknown>).includes(contactId), true, 'The test Visit__c names the test Contact');
            expectEqual(writesSent(journey!, 'delete'), [], 'Deletes sent');
            expectEqual(adaptedDataSetFiles(journey!), [], 'Data set files written by a test run');
        });

        await journey.step('one notification names each object inserted; the count box keeps 50, Delete test records appears, and Test run waits for it', () => {
            const notification = journey!.notifications.slice(-1)[0];
            expectEqual({ kind: notification?.kind, buttons: notification?.buttons }, { kind: 'information', buttons: ['View results'] }, 'The notification\'s kind and buttons');
            expectEqual(notification?.text, `Test run: ${ORG_LABEL} took 1 Contact, 1 Visit__c, inserted parents first. They stay in the org until you choose Delete test records.`, 'The notification');
            const screen = journey!.screen();
            expectEqual(screen.get('textbox', 'Visit__c records per new Contact record').value, '50', 'The count box');
            expectEqual(screen.get('button', 'Delete test records of Visit__c: 2 records').states.includes('disabled'), false, 'Delete test records');
            expectEqual(screen.get('button', 'Test run of Visit__c').states.includes('disabled'), true, 'Test run while its records are in the org');
            expectEqual(screen.get('button', 'Insert records of Visit__c').states.includes('disabled'), true, 'Insert records, with nothing previewed');
        });

        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.waitForConfirmation();
        await journey.step('the delete asks first, naming the records and the sandbox', () => {
            expectEqual(confirmationOnScreen(journey!).title, `Delete 2 test records from ${ORG_LABEL}?`, 'The confirmation');
            expectEqual(writesSent(journey!, 'delete'), [], 'Deletes before the confirmation is answered');
        });
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/^2 test records were deleted/, 0);

        await journey.step('the Visit__c is deleted before the Contact, by the Ids the org gave them, and the button is gone', () => {
            const deletes = writesSent(journey!, 'delete');
            expectEqual(deletes.map(deleteRequest => deleteRequest.objectApiName), ['Visit__c', 'Contact'], 'The delete requests, children first');
            const contactResults = resultsOf(journey!, 'Contact');
            expectEqual([contactResults.outcome, contactResults.insertedRecordIds, contactResults.rollback.deletedRecordIds], ['rolledBack', [], deletes[1].records], 'The Contact results file');
            expectEqual(journey!.notifications.slice(-1)[0]?.text, `2 test records were deleted from ${ORG_LABEL}, children first. The org holds none of them.`, 'The notification');
            expectEqual(buttonsNamed(journey!, /^Delete test records of Visit__c/).length, 0, 'Delete test records buttons left');
            expectEqual(journey!.screen().get('button', 'Test run of Visit__c').states.includes('disabled'), false, 'Test run, for another try');
        });

    }, 60000);

    test('the org rejects the Visit__c: the Contact it had inserted is deleted again, and the notification names the object, the field and the org\'s error', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        journey.org.insertAnswer = (_username, objectApiName, records) => objectApiName === 'Visit__c'
            ? records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'Required fields are missing: [Visit_Date__c]', fields: ['Visit_Date__c'] }] }))
            : undefined;

        await testRunVisit(journey);

        await journey.step('nothing is left in the org, and the error says what the org said', () => {
            expectEqual(writesSent(journey!, 'delete').map(deleteRequest => [deleteRequest.objectApiName, deleteRequest.records.length]), [['Contact', 1]], 'The delete requests');
            expectEqual([resultsOf(journey!, 'Contact').outcome, resultsOf(journey!, 'Contact').insertedRecordIds], ['rolledBack', []], 'The Contact results file');
            const notification = journey!.notifications.slice(-1)[0];
            expectEqual({ kind: notification?.kind, buttons: notification?.buttons }, { kind: 'error', buttons: ['View errors'] }, 'The notification\'s kind and buttons');
            const notificationText = unescaped(notification?.text);
            expectEqual(notificationText, `Test run: ${ORG_LABEL} refused the Visit__c record. Field Visit_Date__c: REQUIRED_FIELD_MISSING -- Required fields are missing: [Visit_Date__c]. Nothing is left in the org.`, 'The notification');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons');
            expectEqual(adaptedDataSetFiles(journey!), [], 'Data set files written by a test run');
        });

    }, 60000);

    test('a delete the org refuses: the notification names the record left and its Ids file, the button stays, and a second try deletes it', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await testRunVisit(journey);
        const [contactId] = resultsOf(journey, 'Contact').insertedRecordIds as string[];
        journey.org.deleteAnswer = (_username, objectApiName, recordIds) => objectApiName === 'Contact'
            ? recordIds.map(recordId => ({ success: false, id: recordId, errors: [{ statusCode: 'DELETE_FAILED', message: 'Your attempt to delete the record could not be completed because it is in use.', fields: [] }] }))
            : undefined;

        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/could not be deleted/, 0);

        await journey.step('the Visit__c went, the Contact is named with its Id, the org\'s error and its results file, and the button counts the one left', () => {
            const notification = journey!.notifications.slice(-1)[0];
            expectEqual({ kind: notification?.kind, buttons: notification?.buttons }, { kind: 'error', buttons: ['View errors'] }, 'The notification\'s kind and buttons');
            const notificationText = unescaped(notification?.text);
            expectEqual(new RegExp(`^1 test record could not be deleted from ${ORG_LABEL} and is still in it: 1 Contact \\(${contactId}\\): DELETE_FAILED -- Your attempt to delete the record could not be completed because it is in use\\., Ids in \\d{8}-\\d{6}-Contact-insert-results\\.json\\. 1 test record was deleted\\. Delete test records tries the rest again\\.$`).test(notificationText), true, `The notification, which was: ${notificationText}`);
            expectEqual(resultsOf(journey!, 'Contact').insertedRecordIds, [contactId], 'The Contact results file still holds the Id');
            journey!.screen().get('button', 'Delete test records of Visit__c: 1 record');
        });

        journey.org.deleteAnswer = () => undefined;
        await journey.click('button', 'Delete test records of Visit__c: 1 record');
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/^1 test record was deleted/, 0);
        await journey.step('the second try deleted the Contact, and the button is gone', () => {
            expectEqual(writesSent(journey!, 'delete').slice(-1)[0].records, [contactId], 'The last delete request');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons left');
        });

    }, 60000);

    test('test records already deleted in the org by hand are let go, so Test run and Generate records are not held up by them', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await testRunVisit(journey);
        journey.org.deleteAnswer = (_username, _objectApiName, recordIds) => recordIds.map(recordId => ({ success: false, id: recordId, errors: [{ statusCode: 'ENTITY_IS_DELETED', message: 'entity is deleted', fields: [] }] }));

        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/had already been deleted in the org/, 0);

        await journey.step('the notification says so, the button is gone and Test run is offered again', () => {
            const notification = journey!.notifications.slice(-1)[0];
            expectEqual({ kind: notification?.kind, text: notification?.text }, { kind: 'information', text: `0 test records were deleted from ${ORG_LABEL}, children first. 2 test records had already been deleted in the org. The org holds none of them.` }, 'The notification');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons left');
            expectEqual(journey!.screen().get('button', 'Test run of Visit__c').states.includes('disabled'), false, 'Test run, for another try');
        });

    }, 60000);

    test('an org selection that answered it is not a sandbox: Test run and Delete test records are refused with the reason, before any confirmation, and nothing is sent', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await testRunVisit(journey);
        const writeCountBefore = journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)).length;

        // THE ROUTER SEES THE SAME STATE, EXCEPT THAT THE ORG CHOSEN ANSWERED IT IS NOT A SANDBOX: THE ORG PICKER OFFERS NO SUCH ORG TO PICK
        const routePanelMessage = RecipeCockpitService.routePanelMessage.bind(RecipeCockpitService);
        jest.spyOn(RecipeCockpitService, 'routePanelMessage').mockImplementation((panelMessage, panelState) => {
            const dataOrgSelection = panelState.dataOrgSelection;
            return dataOrgSelection?.orgTypeDetail
                ? routePanelMessage(panelMessage, { ...panelState, dataOrgSelection: { ...dataOrgSelection, orgTypeDetail: { ...dataOrgSelection.orgTypeDetail, isSandbox: false } } })
                : routePanelMessage(panelMessage, panelState);
        });

        const notificationCountBefore = journey.notifications.length;
        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.waitForNotification(/^No Visit__c test record was deleted: /, notificationCountBefore);
        await journey.click('button', 'Generate new records of Contact');
        await journey.click('button', 'Test run of Contact');
        await journey.waitForNotification(/^No Contact test record was inserted: /, notificationCountBefore);

        await journey.step('each refusal names the org and the rule, no confirmation is asked, and the org is not written to', () => {
            expectEqual(journey!.notifications.slice(notificationCountBefore).map(refusal => `${refusal.kind}: ${refusal.text}`), [
                'warning: No Visit__c test record was deleted: qa is not a sandbox or scratch org, and a test run writes only to a sandbox or scratch org.',
                'warning: No Contact test record was inserted: qa is not a sandbox or scratch org, and a test run writes only to a sandbox or scratch org.'
            ], 'The refusals');
            expectEqual(confirmationOnScreen(journey!).title, undefined, 'A confirmation on screen');
            expectEqual(journey!.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)).length, writeCountBefore, 'Writes to the org, as before the refused clicks');
        });

    }, 60000);

    test('the org is asked again after the confirmation: one that no longer answers it is a sandbox gets no test record', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await journey.click('button', 'Test run of Visit__c');
        await journey.waitForConfirmation();
        const answerQuery = journey.org.queryAnswer;
        journey.org.queryAnswer = (username, soql) => /\bFROM\s+Organization\b/i.test(soql)
            ? { totalSize: 1, done: true, records: [{ attributes: { type: 'Organization' }, IsSandbox: false, OrganizationType: 'Enterprise Edition', TrialExpirationDate: null }] }
            : answerQuery(username, soql);
        const notificationCountBefore = journey.notifications.length;
        await journey.answerConfirmation('Test run');
        await journey.waitForNotification(/^No Visit__c test record was inserted: /, notificationCountBefore);

        await journey.step('the refusal says what the org answered, and nothing was written', () => {
            const refusalText = journey!.notifications.slice(-1)[0]?.text ?? '';
            expectEqual(refusalText.includes('and the Treecipe Adapter inserts only into a sandbox or scratch org.'), true, `The refusal, which was: ${refusalText}`);
            expectEqual(journey!.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)), [], 'Writes to any org');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons');
        });

    }, 60000);

    test('a Visit__c request the org never answers: the run stops as an insert does, and the Contact it had inserted is deleted again', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        journey.org.insertAnswer = (_username, objectApiName) => {
            if ( objectApiName === 'Visit__c' ) { throw new Error('socket hang up'); }
            return undefined;
        };

        await journey.click('button', 'Test run of Visit__c');
        await journey.answerConfirmation('Test run');
        await journey.waitForNotification(/Visit__c/, 0);

        await journey.step('the outcome is an error that does not quote the failure, the Contact is deleted, and the org holds no test record', () => {
            const notification = journey!.notifications.slice(-1)[0];
            expectEqual(notification?.kind, 'error', `The notification's kind, of: ${notification?.text}`);
            expectEqual(notification?.text.includes('socket hang up'), false, 'The thrown error is quoted');
            expectEqual(writesSent(journey!, 'delete').map(deleteRequest => deleteRequest.objectApiName), ['Contact'], 'The delete requests');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons');
        });

    }, 60000);

    test('Cancel on either confirmation sends nothing: no test record is inserted, and none is deleted', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        await journey.click('button', 'Test run of Visit__c');
        await journey.answerConfirmation('Cancel');
        await journey.step('a cancelled test run inserts nothing and offers no delete', () => {
            expectEqual(writesSent(journey!, 'insert'), [], 'Inserts sent');
            expectEqual(buttonsNamed(journey!, /^Delete test records of/).length, 0, 'Delete test records buttons');
            expectEqual(journey!.screen().get('button', 'Test run of Visit__c').states.includes('disabled'), false, 'Test run, for another try');
        });

        await testRunVisit(journey);
        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.answerConfirmation('Cancel');
        await journey.step('a cancelled delete deletes nothing, and the button stays', () => {
            expectEqual(writesSent(journey!, 'delete'), [], 'Deletes sent');
            journey!.screen().get('button', 'Delete test records of Visit__c: 2 records');
        });

    }, 60000);

    test('a second test run forged while the first one\'s records are in the org is refused, saying to delete them first', async () => {

        journey = await openAdapterJourney();
        await openVisitGenerateView(journey);
        const testRunMessages: Array<{ command: string; [key: string]: unknown }> = [];
        const routePanelMessage = RecipeCockpitService.routePanelMessage.bind(RecipeCockpitService);
        jest.spyOn(RecipeCockpitService, 'routePanelMessage').mockImplementation((panelMessage, panelState) => {
            if ( panelMessage?.command === 'testRunUpdaterNewRecords' ) { testRunMessages.push({ ...panelMessage, command: panelMessage.command }); }
            return routePanelMessage(panelMessage, panelState);
        });
        await testRunVisit(journey);
        const insertCountBefore = writesSent(journey, 'insert').length;

        // THE PANEL'S OWN BUTTON IS OFF BY NOW, SO THE MESSAGE IT SENT THE FIRST TIME IS SENT AGAIN
        const notificationCountBefore = journey.notifications.length;
        await journey.forgePanelMessage(testRunMessages[0]);
        await journey.waitForNotification(/^No Visit__c test record was inserted: /, notificationCountBefore);

        await journey.step('the refusal says what to do, and nothing more is inserted', () => {
            expectEqual(journey!.notifications.slice(-1)[0]?.text, 'No Visit__c test record was inserted: the records of the last test run are still in the org. Choose Delete test records first.', 'The refusal');
            expectEqual(writesSent(journey!, 'insert').length, insertCountBefore, 'Insert requests');
        });

    }, 60000);

    test('a delete is refused, and the records kept, from another sandbox, when the org cannot be connected to, and when it no longer answers it is a sandbox', async () => {

        journey = await openAdapterJourney();
        journey.org.addAuthorization({ username: 'staging@example.com.staging', aliases: ['staging'], orgId: '00D000000000STGAAA', instanceUrl: 'https://acme--staging.sandbox.my.salesforce.com', isSandbox: true });
        await openVisitGenerateView(journey);
        await testRunVisit(journey);
        const refusals = () => journey!.notifications.filter(notification => /^No Visit__c test record was deleted: /.test(notification.text)).map(notification => notification.text);

        const getConnection = SalesforceOrgService.getConnection.bind(SalesforceOrgService);
        const connectionSpy = jest.spyOn(SalesforceOrgService, 'getConnection');
        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.waitForConfirmation();
        connectionSpy.mockRejectedValueOnce(new Error('expired access/refresh token'));
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/could not be connected to/, 0);
        connectionSpy.mockImplementation(getConnection);

        const answerQuery = journey.org.queryAnswer;
        journey.org.queryAnswer = (username, soql) => /\bFROM\s+Organization\b/i.test(soql)
            ? { totalSize: 1, done: true, records: [{ attributes: { type: 'Organization' }, IsSandbox: false, OrganizationType: 'Enterprise Edition', TrialExpirationDate: null }] }
            : answerQuery(username, soql);
        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.answerConfirmation('Delete test records');
        await journey.waitForNotification(/deletes only in a sandbox or scratch org\.$/, 0);
        journey.org.queryAnswer = answerQuery;

        await journey.click('button', 'Refresh orgs: check the org connections again');
        await journey.pickOrg('staging');
        await journey.click('button', 'Delete test records of Visit__c: 2 records');
        await journey.waitForNotification(/they were inserted into qa@example\.com\.qa/, 0);

        await journey.step('three refusals, each with what to do; nothing was deleted and the button still counts both records', () => {
            expectEqual(refusals().length, 3, `The refusals: ${JSON.stringify(refusals())}`);
            expectEqual(refusals()[0].startsWith(`No Visit__c test record was deleted: ${ORG_LABEL} could not be connected to. `), true, `The first refusal: ${refusals()[0]}`);
            expectEqual(refusals()[0].includes('expired access'), false, 'The connection error is quoted');
            expectEqual(refusals()[2], 'No Visit__c test record was deleted: they were inserted into qa@example.com.qa. Select it in Target Org Manager, then choose Delete test records again.', 'The last refusal');
            expectEqual(writesSent(journey!, 'delete'), [], 'Deletes sent to any org');
            journey!.screen().get('button', 'Delete test records of Visit__c: 2 records');
        });

    }, 60000);

    test('a preview is left alone by a test run, and Generate records then asks to delete the test record first', async () => {

        journey = await openAdapterJourney();
        await chooseParent(journey);
        await journey.click('button', 'Load records');
        await journey.click('button', 'Generate new records of Contact');
        await journey.type('Contact records per loaded Account record', '2');
        await journey.click('button', 'Generate records of Contact');
        await journey.answerConfirmation('Generate records');
        await journey.waitForNotification(/^Generated \d+ new Contact records/, 0);
        const previewLine = `${ACCOUNT_COUNT * 2} new Contact records, 2 per Account record`;

        await journey.click('button', 'Test run of Contact');
        await journey.waitForConfirmation();
        await journey.step('the confirmation is for one Contact', () => {
            expectEqual(confirmationOnScreen(journey!).title, `Insert 1 test record into ${ORG_LABEL}?`, 'The confirmation');
        });
        await journey.answerConfirmation('Test run');
        await journey.waitForNotification(TEST_RUN_NOTIFICATION, 0);

        await journey.step('one Contact went in under the first loaded Account, and the 402 previewed are still there to insert', () => {
            const inserts = writesSent(journey!, 'insert');
            expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), [['Contact', 1]], 'The insert requests');
            expectEqual((inserts[0].records[0] as Record<string, unknown>).AccountId, ACCOUNT_IDS[0], 'The parent of the test Contact');
            const screen = journey!.screen();
            const previewLines = screen.lines(screen.get('region', 'Generate new records of Contact'));
            expectEqual(previewLines.some(line => line.includes(previewLine)), true, `The preview still says "${previewLine}": ${JSON.stringify(previewLines.filter(line => /402|new Contact/.test(line)))}`);
            expectEqual(screen.get('textbox', 'Contact records per loaded Account record').value, '2', 'The count box');
            expectEqual(screen.get('button', 'Insert records of Contact').states.includes('disabled'), false, 'Insert records of the preview');
        });

        await journey.click('button', 'Insert records of Contact');
        await journey.waitForConfirmation();
        await journey.step('Insert records asks to delete the test record first, and Cancel sends nothing', () => {
            expectEqual(confirmationOnScreen(journey!).title, `Delete 1 test record from ${ORG_LABEL}?`, 'The confirmation');
        });
        await journey.answerConfirmation('Cancel');
        await journey.step('a cancelled delete leaves the insert unstarted', () => {
            expectEqual(writesSent(journey!, 'insert').length, 1, 'Insert requests');
            expectEqual(writesSent(journey!, 'delete'), [], 'Delete requests');
            expectEqual(confirmationOnScreen(journey!).title, undefined, 'A confirmation on screen');
        });

        await journey.click('button', 'Generate records of Contact');
        await journey.waitForConfirmation();
        await journey.step('Generate records asks to delete the test record first, and has generated nothing yet', () => {
            expectEqual(confirmationOnScreen(journey!).title, `Delete 1 test record from ${ORG_LABEL}?`, 'The confirmation');
            expectEqual(writesSent(journey!, 'delete'), [], 'Deletes before the confirmation is answered');
        });
        await journey.answerConfirmation('Delete test records, then generate');
        await journey.waitForConfirmation();
        await journey.step('the test Contact is deleted, and the generate then asks as it always does', () => {
            expectEqual(writesSent(journey!, 'delete').map(deleteRequest => [deleteRequest.objectApiName, deleteRequest.records.length]), [['Contact', 1]], 'The delete requests');
            expectEqual(confirmationOnScreen(journey!).title, `Generate ${ACCOUNT_COUNT * 2} new Contact records under the loaded Account records?`, 'The confirmation');
        });
        await journey.answerConfirmation('Generate records');

    }, 60000);

});
