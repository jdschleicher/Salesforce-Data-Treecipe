import * as fs from 'fs';
import * as path from 'path';
import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import {
    FIXED_VALUES_RELATIVE_PATH,
    OBJECTS_WRAPPER_RELATIVE_PATH,
    RECIPE_RELATIVE_PATH,
    TREE_NAME,
    expectEqual,
    fileChangesSince,
    filteredRecipeOf,
    generateAndInsert,
    insertsSent,
    readFixtureFile,
    readWorkspaceFile
} from './TreecipeTabWorkspace';

/*
    The Treecipe tab's journeys (#578), each on its own copy of treecipeTabWorkspace: what a reader
    changes on a tree card, what the card then shows, and what Generate then writes and sends. Files are
    checked by their content and org calls by object and order, never by the cockpit's internal state.
*/

const recipeObjectNames = (recipeText: string) => [...recipeText.matchAll(/^\s*- object: (\S+)$/gm)].map(objectLine => objectLine[1]);
const recipeLinesOf = (recipeText: string, fieldApiName: string) => recipeText.split('\n').filter(recipeLine => new RegExp(`^\\s+${fieldApiName}: `).test(recipeLine)).map(recipeLine => recipeLine.trim());

export const TREECIPE_TAB_JOURNEYS: Array<{ name: string; run(journey: RecipeCockpitJourney): Promise<void> }> = [

    {
        name: 'unlink an object and keep its child (#824): the pop-up lists the child unticked, and Generate sends the child without its lookup',
        run: async journey => {

            await journey.click('button', 'Contact: Included — click to exclude');

            await journey.step('the pop-up offers Visit__c, unticked, and nothing is stored yet', () => {
                const screen = journey.screen();
                const popUp = screen.get('dialog', 'Unlink Contact');
                const visitBox = screen.get('checkbox', 'Visit__c', popUp);
                expectEqual(visitBox.states.includes('checked'), false, 'Visit__c starts unticked');
                screen.get('button', 'Contact: Included — click to exclude');
            });

            await journey.click('button', 'Unlink');

            await journey.step('Contact reads excluded and Visit__c stays included, its lookup to Contact cut', () => {
                const screen = journey.screen();
                expectEqual(screen.findAll('dialog'), [], 'The dialogs on screen');
                screen.get('text', 'Contact (Account_NickName) (excluded)');
                screen.get('button', 'Contact: Excluded — click to include');
                screen.get('text', 'Visit__c (Contact_NickName) (impacted)');
                screen.get('text', 'parent Contact excluded');
                screen.get('text', '2 of 3 objects · 1 impacted · 51 fields');
            });

            const datasetFolder = await generateAndInsert(journey);

            await journey.step('the filtered recipe and the data set source leave Contact out and keep Visit__c without Contact__c', () => {
                const filteredRecipe = filteredRecipeOf(journey, datasetFolder);
                expectEqual(recipeObjectNames(filteredRecipe), ['Account', 'Visit__c'], 'The objects of the filtered recipe');
                expectEqual(recipeLinesOf(filteredRecipe, 'Contact__c'), [], 'Visit__c\'s lookup to Contact');
                const datasetSource = JSON.parse(readWorkspaceFile(journey, `${datasetFolder}/BaseArtifactFiles/datasetSource.json`));
                expectEqual(datasetSource.excludedObjectApiNames, ['Contact'], 'datasetSource.json excludedObjectApiNames');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
            });

            await journey.step('Account and Visit__c are sent', () => {
                expectEqual(insertsSent(journey).map(insert => insert.objectApiName), ['Account', 'Visit__c'], 'The objects inserted, in order');
            });

        }
    },

    {
        name: 'unlink an object with its child ticked in the pop-up (#824): both are left out, and re-linking the object brings back only it',
        run: async journey => {

            await journey.click('button', 'Contact: Included — click to exclude');
            await journey.click('checkbox', 'Visit__c');
            await journey.click('button', 'Unlink');

            await journey.step('Contact and Visit__c read excluded, and the card counts the object left', () => {
                const screen = journey.screen();
                screen.get('text', 'Contact (Account_NickName) (excluded)');
                screen.get('text', 'Visit__c (Contact_NickName) (excluded)');
                screen.get('button', 'Visit__c: Excluded — click to include');
                screen.get('text', '1 of 3 objects · 51 fields');
            });

            const datasetFolder = await generateAndInsert(journey);

            await journey.step('the filtered recipe and the data set source leave Contact and Visit__c out', () => {
                expectEqual(recipeObjectNames(filteredRecipeOf(journey, datasetFolder)), ['Account'], 'The objects of the filtered recipe');
                const datasetSource = JSON.parse(readWorkspaceFile(journey, `${datasetFolder}/BaseArtifactFiles/datasetSource.json`));
                expectEqual(datasetSource.excludedObjectApiNames, ['Contact', 'Visit__c'], 'datasetSource.json excludedObjectApiNames');
            });

            await journey.click('button', 'Contact: Excluded — click to include');

            await journey.step('Contact comes back with no pop-up, and Visit__c stays unlinked', () => {
                const screen = journey.screen();
                expectEqual(screen.findAll('dialog'), [], 'The dialogs on screen');
                screen.get('button', 'Contact: Included — click to exclude');
                screen.get('button', 'Visit__c: Excluded — click to include');
                screen.get('text', '2 of 3 objects · 51 fields');
            });

        }
    },

    {
        name: 'untick every field of an object (#611): its row says no records will be generated, its children follow it out, and Generate writes and sends the tree without them',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Contact');
            await journey.click('checkbox', /^All fields of Contact: /);

            await journey.step('Contact\'s row shows only the red message, its chain link is a disabled status, and Visit__c names why it is out', () => {
                const screen = journey.screen();
                screen.get('text', 'NO FIELDS SELECTED SO NO RECORDS WILL BE GENERATED');
                const contactLink = screen.get('button', 'Contact: No fields selected, so no records will be generated. Tick a field to include it');
                expectEqual(contactLink.states.includes('disabled'), true, 'Contact\'s chain link is disabled');
                screen.get('text', 'Contact (Account_NickName) (no fields selected)');
                const screenNames = screen.all().map(node => node.name);
                // VISIT__C'S CHIP STILL NAMES CONTACT; CONTACT'S OWN NICKNAME AND ITS CHIP TO ACCOUNT ARE GONE
                expectEqual(screenNames.filter(name => /^Contact_NickName(?!, friend \d+ of Contact_NickName: go to Contact$)|^Account_NickName, friend|^Create \d+ Contact record/.test(name)), [], 'Contact\'s nickname, friend chip and record count');
                screen.get('text', 'auto-excluded — parent Contact has no fields selected');
                screen.get('button', 'Visit__c: Excluded because parent Contact has no fields selected');
                screen.get('text', '1 of 3 objects · 51 fields');
            });

            const datasetFolder = await generateAndInsert(journey);

            await journey.step('the filtered recipe and the data set source leave Contact and Visit__c out', () => {
                expectEqual(recipeObjectNames(filteredRecipeOf(journey, datasetFolder)), ['Account'], 'The objects of the filtered recipe');
                const datasetSource = JSON.parse(readWorkspaceFile(journey, `${datasetFolder}/BaseArtifactFiles/datasetSource.json`));
                expectEqual(datasetSource.excludedObjectApiNames, ['Contact', 'Visit__c'], 'datasetSource.json excludedObjectApiNames');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
            });

            await journey.step('only Account is sent', () => {
                expectEqual(insertsSent(journey).map(insert => insert.objectApiName), ['Account'], 'The objects inserted, in order');
            });

            await journey.click('checkbox', 'LastName: Unticked — click to generate this field');

            // #677: AccountId IS STILL UNTICKED, AND IT IS CONTACT'S ONLY LOOKUP INTO THE TREE
            await journey.step('one ticked field clears the red message, and Contact stays cut off by its removed lookup with its boxes still clickable', () => {
                const screen = journey.screen();
                expectEqual(screen.findAll('text', 'NO FIELDS SELECTED SO NO RECORDS WILL BE GENERATED').length, 0, 'The red message is gone');
                screen.get('text', 'cut off — Contact.AccountId removed');
                const contactLink = screen.get('button', 'Contact: Cut off because Contact.AccountId was removed. Tick it to include Contact');
                expectEqual(contactLink.states.includes('disabled'), true, 'Contact\'s chain link is disabled');
                screen.get('button', 'Visit__c: Excluded because parent Contact is excluded');
            });

            await journey.click('checkbox', 'AccountId: Unticked — click to generate this field');

            await journey.step('ticking the lookup brings Contact and Visit__c back', () => {
                const screen = journey.screen();
                screen.get('button', 'Contact: Included — click to exclude');
                screen.get('button', 'Visit__c: Included — click to exclude');
            });

        }
    },

    {
        name: 'untick a field: All fields reads mixed, RecordTypeId stays ticked, and the generated recipe drops the field',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            await journey.click('checkbox', 'Region__c: Ticked — click to leave this field out');

            await journey.step('All fields reads mixed, and RecordTypeId says why it cannot be unticked', () => {
                const screen = journey.screen();
                screen.get('checkbox', 'Region__c: Unticked — click to generate this field');
                const allFieldsBox = screen.get('checkbox', /^All fields of Account: /);
                expectEqual({ name: allFieldsBox.name, states: allFieldsBox.states },
                    { name: 'All fields of Account: 22 of 23 fields ticked — click to tick every field', states: ['mixed'] }, 'The All fields box');
                const recordTypeIdBox = screen.get('checkbox', /^RecordTypeId: /);
                expectEqual({ name: recordTypeIdBox.name, states: recordTypeIdBox.states },
                    { name: 'RecordTypeId: Cannot be unticked: record-type sections depend on it', states: ['checked', 'disabled'] }, 'The RecordTypeId box');
            });

            const datasetFolder = await generateAndInsert(journey);

            await journey.step('the filtered recipe and the Account sent have no Region__c, and the recipe file is unchanged', () => {
                expectEqual(recipeLinesOf(filteredRecipeOf(journey, datasetFolder), 'Region__c'), [], 'Region__c lines in the filtered recipe');
                expectEqual(recipeLinesOf(filteredRecipeOf(journey, datasetFolder), 'Rating__c').length, 1, 'Rating__c lines in the filtered recipe');
                const [accountInsert] = insertsSent(journey);
                expectEqual({ objectApiName: accountInsert.objectApiName, hasRegion: 'Region__c' in accountInsert.records[0], hasRating: 'Rating__c' in accountInsert.records[0] },
                    { objectApiName: 'Account', hasRegion: false, hasRating: true }, 'The Account record sent');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
            });

        }
    },

    {
        name: 'set a record count: the card says Create 5, the filtered recipe carries count: 5, and the recipe file is unchanged',
        run: async journey => {

            await journey.click('button', 'Create 1 Account record(s), edit count');
            await journey.type('Account record(s)', '5');
            await journey.press('Account record(s)', 'Enter');

            await journey.step('the count reads Create 5', () => {
                journey.screen().get('button', 'Create 5 Account record(s), changed from the recipe\'s 1, edit count');
            });

            const datasetFolder = await generateAndInsert(journey);

            await journey.step('the filtered recipe counts 5 Accounts, 5 are sent, and the recipe file still says 1', () => {
                const filteredRecipe = filteredRecipeOf(journey, datasetFolder);
                expectEqual(/- object: Account\n {2}nickname: Account_NickName\n {2}count: (\d+)/.exec(filteredRecipe)?.[1], '5', 'The Account count in the filtered recipe');
                expectEqual(insertsSent(journey).map(insert => `${insert.objectApiName} × ${insert.records.length}`), ['Account × 5', 'Contact × 5', 'Visit__c × 5'], 'The records sent, in order');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
            });

        }
    },

    {
        name: 'edit a value, then Clear it: the confirmation names both files, Save pins the value, and Clear puts the lines back',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            await journey.click('button', 'Region__c: Edit the faker expression, or give the field a fixed value');
            await journey.type('Value or faker expression for Account.Region__c', 'EMEA');
            await journey.click('button', 'Save', { role: 'group', name: 'Edit Account.Region__c' });

            await journey.waitForConfirmation();
            await journey.step('the confirmation names the recipe and leaves every other line alone', () => {
                const screen = journey.screen();
                const confirmationText = screen.lines(screen.get('dialog', 'Write a fixed value into Account.Region__c?')).join('\n');
                expectEqual(confirmationText.includes(`This writes to "${RECIPE_RELATIVE_PATH.split('/').pop()}": Account.Region__c becomes "EMEA" on every Account in it`), true, `The confirmation names the recipe: ${confirmationText}`);
            });

            let fileChangeCountBefore = journey.fileChanges.length;
            await journey.answerConfirmation('Write to recipe');

            await journey.step('every Region__c line holds EMEA, and the fixed-values file records the lines it replaced', () => {
                expectEqual(fileChangesSince(journey, fileChangeCountBefore), [`written ${FIXED_VALUES_RELATIVE_PATH}`, `written ${RECIPE_RELATIVE_PATH}`], 'Files written');
                expectEqual(recipeLinesOf(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), 'Region__c'), ['Region__c: "EMEA"'], 'Region__c lines in the recipe');
                expectEqual(readWorkspaceFile(journey, FIXED_VALUES_RELATIVE_PATH).includes('faker.lorem.text(40)'), true, 'The fixed-values file keeps the original line');
                journey.screen().get('button', 'Region__c: Fixed value — click to change or clear it');
            });

            await journey.click('button', 'Region__c: Fixed value — click to change or clear it');
            await journey.click('button', 'Clear', { role: 'group', name: 'Edit Account.Region__c' });

            await journey.waitForConfirmation();
            await journey.step('the Clear confirmation names the recipe and its fixed-values file', () => {
                const screen = journey.screen();
                const confirmationText = screen.lines(screen.get('dialog', 'Clear the edit of Account.Region__c?')).join('\n');
                expectEqual([RECIPE_RELATIVE_PATH, FIXED_VALUES_RELATIVE_PATH].map(relativePath => confirmationText.includes(`"${relativePath.split('/').pop()}"`)), [true, true], `The Clear confirmation names both files: ${confirmationText}`);
            });

            fileChangeCountBefore = journey.fileChanges.length;
            await journey.answerConfirmation('Put back');

            await journey.step('the recipe is byte for byte what Generate Treecipe wrote, and the fixed-values file is gone', () => {
                expectEqual(fileChangesSince(journey, fileChangeCountBefore), [`written ${RECIPE_RELATIVE_PATH}`, `removed ${FIXED_VALUES_RELATIVE_PATH}`], 'Files written or removed');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
                journey.screen().get('button', 'Region__c: Edit the faker expression, or give the field a fixed value');
            });

        }
    },

    {
        name: 'choose picklist values from the tiles: Save writes the faker-js expression, and Reset to generated restores the line',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            await journey.click('button', 'Rating__c: Edit the faker expression, or give the field a fixed value');
            await journey.click('button', 'Edit values of Rating__c');
            await journey.click('checkbox', 'Cold', { role: 'group', name: 'Values of Account.Rating__c' });
            await journey.click('button', 'Save', { role: 'group', name: 'Edit values of Account.Rating__c' });

            await journey.waitForConfirmation();
            await journey.step('the confirmation shows the faker-js expression the ticked values make', () => {
                const screen = journey.screen();
                const confirmationText = screen.lines(screen.get('dialog', 'Write an edited faker expression into Account.Rating__c?')).join('\n');
                expectEqual(confirmationText.includes('Account.Rating__c becomes "${{ faker.helpers.arrayElement([`Hot`,`Warm`]) }}" on every Account in it'), true, `The confirmation: ${confirmationText}`);
            });

            await journey.answerConfirmation('Write to recipe');

            await journey.step('the Rating__c line is that expression, and the row reads edited', () => {
                expectEqual(recipeLinesOf(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), 'Rating__c')[0], 'Rating__c: "${{ faker.helpers.arrayElement([`Hot`,`Warm`]) }}"', 'The Rating__c line');
                journey.screen().get('button', 'Rating__c: Edited expression — click to change or clear it');
            });

            await journey.click('button', 'Edit values of Rating__c');
            await journey.click('button', 'Reset to generated', { role: 'group', name: 'Edit values of Account.Rating__c' });
            await journey.answerConfirmation('Put back');

            await journey.step('the recipe is byte for byte what Generate Treecipe wrote, and every value is ticked again', () => {
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
                journey.screen().get('button', 'Rating__c: Edit the faker expression, or give the field a fixed value');
            });

        }
    },

    {
        name: 'test a field\'s faker value (#718): its expression runs once, the example shows under it, and nothing is written',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            const fileChangeCountBefore = journey.fileChanges.length;
            await journey.click('button', 'Test the faker value of Account.AccountNumber');

            await journey.step('an eight-digit example shows under the expression, and no file is written', () => {
                const exampleNode = journey.screen().get('text', /^Example: /);
                expectEqual(/^Example: \d{8}$/.test(exampleNode.name), true, `The example "${exampleNode.name}" is eight digits`);
                expectEqual(fileChangesSince(journey, fileChangeCountBefore), [], 'Files written');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), readFixtureFile(RECIPE_RELATIVE_PATH), 'The recipe file');
            });

            await journey.step('a lookup has no button to test', () => {
                expectEqual(journey.screen().findAll('button', 'Test the faker value of Contact.AccountId').length, 0, 'Contact.AccountId\'s test button');
            });

        }
    },

    {
        name: 'test an edited expression (#739): Faker? picks Website URL, Save writes it, and the test runs the edit, not the recipe\'s lorem text',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            await journey.click('button', /^Faker\? Region__c: /);
            await journey.type('Search faker functions for Account.Region__c', 'url');
            await journey.click('button', 'Use Website URL (${{faker.internet.url()}}) for Account.Region__c');
            await journey.click('button', 'Save', { role: 'group', name: 'Edit Account.Region__c' });
            await journey.waitForConfirmation();
            await journey.answerConfirmation('Write to recipe');

            await journey.step('the row shows the edit, and its test button is still there', () => {
                const screen = journey.screen();
                screen.get('text', '${{faker.internet.url()}}');
                screen.get('button', 'Test the faker value of Account.Region__c');
                expectEqual(JSON.stringify(JSON.parse(readWorkspaceFile(journey, FIXED_VALUES_RELATIVE_PATH))).includes('faker.internet.url()'), true, 'The fixed-values file holds the edit');
            });

            const fileChangeCountBefore = journey.fileChanges.length;
            const recipeBeforeTest = readWorkspaceFile(journey, RECIPE_RELATIVE_PATH);
            await journey.click('button', 'Test the faker value of Account.Region__c');

            await journey.step('the example is a URL from the edit, not lorem text from the recipe, and nothing is written', () => {
                const exampleNode = journey.screen().get('text', /^Example: /);
                expectEqual(/^Example: https?:\/\//.test(exampleNode.name), true, `The example "${exampleNode.name}" is a URL`);
                expectEqual(fileChangesSince(journey, fileChangeCountBefore), [], 'Files written');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), recipeBeforeTest, 'The recipe file');
            });

        }
    },

    {
        name: '✎ asks Hard-coded value or Faker function (#808): Faker function lists inside the editor, a pick is fine-tuned in the box, and Save writes the tuned expression',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            await journey.click('button', 'Region__c: Edit the faker expression, or give the field a fixed value');

            await journey.step('the editor opens on Faker function, its box holding the recipe\'s expression, with no list yet', () => {
                const screen = journey.screen();
                const choice = screen.get('group', 'Value source for Account.Region__c');
                expectEqual(screen.lines(choice), ['group "Value source for Account.Region__c"', '  button "Hard-coded value"', '  button "Faker function" [pressed, collapsed]'], 'The two choices');
                expectEqual(screen.findAll('group', 'Faker functions for Account.Region__c').length, 0, 'An open list');
            });

            await journey.click('button', 'Faker function', { role: 'group', name: 'Value source for Account.Region__c' });
            await journey.type('Search faker functions for Account.Region__c', 'city');
            await journey.click('button', 'Use City (${{faker.location.city()}}) for Account.Region__c');
            await journey.type('Value or faker expression for Account.Region__c', '${{faker.location.city().toUpperCase()}}');
            await journey.click('button', 'Save', { role: 'group', name: 'Edit Account.Region__c' });
            await journey.waitForConfirmation();
            await journey.answerConfirmation('Write to recipe');

            await journey.step('the recipe\'s Region__c line is the tuned expression, and the row reads edited', () => {
                expectEqual(recipeLinesOf(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), 'Region__c'), ['Region__c: "${{faker.location.city().toUpperCase()}}"'], 'Region__c lines in the recipe');
                journey.screen().get('button', 'Region__c: Edited expression — click to change or clear it');
            });

        }
    },

    {
        name: 'see which fields are required and filter by it (#747): Name carries the outlined R, Required and TODOs only combine, and an empty result is said',
        run: async journey => {

            await journey.click('button', 'Show or hide the fields of Account');
            const fileChangeCountBefore = journey.fileChanges.length;

            await journey.step('Account.Name carries the outlined R, named for why, and Account has no VR or formula field to filter by', () => {
                const screen = journey.screen();
                screen.get('img', 'Name is required by Salesforce (standard field)');
                expectEqual(screen.findAll('img', /is required by its field definition$/).length, 0, 'Fields required by their own definition');
                expectEqual(screen.get('checkbox', 'VR (Account)').states.includes('disabled'), true, 'The VR box is disabled');
                expectEqual(screen.get('checkbox', 'Formula (Account)').states.includes('disabled'), true, 'The Formula box is disabled');
            });

            await journey.click('checkbox', 'Required (Account)');

            await journey.step('Required shows only Name among Account\'s fields', () => {
                const screen = journey.screen();
                expectEqual(screen.get('checkbox', 'Required (Account)').states.includes('checked'), true, 'The Required box is ticked');
                expectEqual(screen.findAll('text', 'Name').length > 0 && screen.findAll('text', 'Rating__c').length === 0, true, 'Name shows and Rating__c is hidden');
            });

            await journey.click('checkbox', 'TODOs only (Account)');

            await journey.step('Required with TODOs only matches no field, and the body says so', () => {
                journey.screen().get('text', 'No field of Account matches Required with TODOs only.');
            });

            await journey.click('checkbox', 'Required (Account)');

            await journey.step('with Required unticked, TODOs only shows its fields again, and nothing was written', () => {
                const screen = journey.screen();
                expectEqual(screen.findAll('text', 'No field of Account matches Required with TODOs only.').length, 0, 'The empty note');
                screen.get('text', 'Rating__c');
                expectEqual(fileChangesSince(journey, fileChangeCountBefore), [], 'Files written');
            });

        }
    },

    {
        name: 'set up a self-reference (#733): the modal writes the copy and its friend into the recipe, the card draws no row for them, and Remove gives the file back byte for byte',
        run: async journey => {

            // THE FIXTURE'S Account HAS NO LOOKUP TO ITSELF: THIS READER'S METADATA GAINED Account.ParentId, AND GENERATE TREECIPE WROTE IT AS A TODO
            const objectsWrapperPath = path.join(journey.workspaceRoot, ...OBJECTS_WRAPPER_RELATIVE_PATH.split('/'));
            const objectsWrapper = JSON.parse(fs.readFileSync(objectsWrapperPath, 'utf8'));
            objectsWrapper.ObjectToObjectInfoMap.Account.RelationshipDetail.parentObjectToFieldReferences = { Account: ['ParentId'] };
            fs.writeFileSync(objectsWrapperPath, JSON.stringify(objectsWrapper));
            const recipePath = path.join(journey.workspaceRoot, ...RECIPE_RELATIVE_PATH.split('/'));
            const recipeWithSelfLookup = readFixtureFile(RECIPE_RELATIVE_PATH).replace(
                '    Name: ${{faker.company.name()}}\n',
                '    Name: ${{faker.company.name()}}\n    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account\n');
            fs.writeFileSync(recipePath, recipeWithSelfLookup);
            await journey.reopen();

            await journey.click('button', 'Set up self-reference for Account · Account_NickName');

            await journey.step('the modal opens on the same structure and lists Contact, the one friend that looks up to Account', () => {
                const screen = journey.screen();
                const [dialog] = screen.findAll('dialog');
                expectEqual(screen.get('radio', 'Use the same relationship structure as this Treecipe', dialog).states.includes('checked'), true, 'The same structure is chosen');
                screen.get('text', 'Contact · Contact_NickName', dialog);
                expectEqual(screen.findAll('text', /Visit__c · /, dialog).length, 0, 'Visit__c, which has no lookup to Account, is not offered');
            });

            const notificationCountBeforeSetUp = journey.notifications.length;
            await journey.answerConfirmation('Save');
            await journey.answerConfirmation('Write to recipe');
            await journey.waitForNotification(/^Set up the self-reference Account_child_NickName under Account/, notificationCountBeforeSetUp);

            await journey.step('the recipe holds the copy wired to Account_NickName and a Contact wired to the copy', () => {
                const recipeText = readWorkspaceFile(journey, RECIPE_RELATIVE_PATH);
                expectEqual(recipeObjectNames(recipeText), ['Account', 'Contact', 'Visit__c', 'Account', 'Contact'], 'The objects of the recipe, in order');
                expectEqual(recipeLinesOf(recipeText, 'ParentId'), ['ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account', 'ParentId: Account_NickName'], 'The ParentId lines');
                expectEqual(recipeLinesOf(recipeText, 'AccountId'), ['AccountId: Account_NickName', 'AccountId: Account_child_NickName'], 'The AccountId lines');
            });

            await journey.step('the card draws the three objects it drew before, and Account\'s button now edits', () => {
                const screen = journey.screen();
                screen.get('button', 'Edit self-reference treecipe for Account · Account_NickName');
                expectEqual(screen.all().filter(node => /_child_NickName/.test(node.name)).map(node => node.name), [], 'Anything on the card naming the copy or its friend');
            });

            await journey.click('button', 'Edit self-reference treecipe for Account · Account_NickName');
            const notificationCountBeforeRemove = journey.notifications.length;
            await journey.answerConfirmation('Remove self-reference');
            await journey.answerConfirmation('Remove from recipe');
            await journey.waitForNotification(/^Removed the self-reference Account_child_NickName/, notificationCountBeforeRemove);

            await journey.step('the recipe is the file it was before the set up, and the button sets up again', () => {
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH), recipeWithSelfLookup, 'The recipe file');
                journey.screen().get('button', 'Set up self-reference for Account · Account_NickName');
            });

        }
    },

];
