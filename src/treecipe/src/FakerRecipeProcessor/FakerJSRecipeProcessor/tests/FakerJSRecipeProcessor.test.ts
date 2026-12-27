import { RecipeMockService } from '../../../RecipeService/tests/mocks/RecipeMockService';
import { FakerJSRecipeProcessor } from '../FakerJSRecipeProcessor';

import { FakerJSExpressionMocker } from './mocks/FakerJSExpressionMocker';

import * as fs from 'fs';
import * as yaml from 'js-yaml';

import { faker } from '@faker-js/faker';
import { ProcessedYamlWrapper } from '../../../RecipeFakerService.ts/FakerJSRecipeFakerService/ProcessedYamlWrapper';
import { FakerJSRecipeFakerService } from '../../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { HOSTILE_PICKLIST_VALUES, ORDINARY_PICKLIST_VALUES } from '../../../RecipeYamlScalar/tests/mocks/HostilePicklistValues';
import { ErrorHandlingService } from '../../../ErrorHandlingService/ErrorHandlingService';
import * as path from 'path';


// the below mock is required to prevent missing vscode module error when FakerJSRecipeProcessor references service layers that have vscode as a required library
jest.mock('vscode', () => ({}), { virtual: true });


describe('Shared FakerJSRecipeProcessor tests', () => {

    const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();

    describe('generateFakeDataBySelectedRecipeFile', () => {
        
        test('should process YAML file and generate fake data', async () => {

            const mockYamlContent = `
  - object: Account
    nickname: standard_account
    count: 2
    fields:
      Name: "\${{ faker.company.name() }}"
      Description: "\${{ faker.company.catchPhrase() }}"
`;
            
            jest.spyOn(fs, 'readFileSync').mockReturnValue(mockYamlContent);
            
            // creating yaml.load "spy" to check what is being passed into the load argument
            // this argument should be mockYamlContent as its the mock value used for fs.readFileSync
            jest.spyOn(yaml, 'load');

            // Mock the evaluateProvidedYamlPropertyValue method
            const expressionEvalSpy = jest.spyOn(fakerJSRecipeProcessor, 'evaluateProvidedYamlPropertyValue')
                                        .mockImplementation(async (fakerJSExpression) => {
                                            const mockedExpressionEval = FakerJSExpressionMocker.getMockValue(fakerJSExpression);
                                            return mockedExpressionEval;
                                        }
                                    );
    
            const fakeTestFile = 'test.yaml';                        
            const result = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile(fakeTestFile);
                
            // Assertions
            expect(fs.readFileSync).toHaveBeenCalledWith(fakeTestFile, 'utf8');

            // below expect assert will not work without spy
            expect(yaml.load).toHaveBeenCalledWith(mockYamlContent, expect.objectContaining({ listener: expect.any(Function) }));

            expect(expressionEvalSpy).toHaveBeenCalledTimes(4); // count is set to 2 and there are 2 fields that have to be evaluated, (2x2=4)

            const parsedResult = JSON.parse(result);

            expect(parsedResult.length).toBe(2);
            expect(parsedResult[0].object).toBe('Account');
            expect(parsedResult[0].nickname).toBe('standard_account');
            expect(parsedResult[0].fields.Name).toBe('Acme Corp');
            expect(parsedResult[0].fields.Description).toBe('Innovative solutions');

        });


        test('should process complex YAML file and generate fake data', async () => {

            const mockYamlContent = RecipeMockService.getFakerJSExpectedEvertyingExampleFullObjectRecipeMarkup();
            
            jest.spyOn(fs, 'readFileSync').mockReturnValue(mockYamlContent);
            
            // creating yaml.load "spy" to check what is being passed into the load argument
            // this argument should be mockYamlContent as its the mock value used for fs.readFileSync
            jest.spyOn(yaml, 'load');
    
            const fakeTestFile = 'test.yaml';                        
            const result = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile(fakeTestFile);

            expect(fs.readFileSync).toHaveBeenCalledWith(fakeTestFile, 'utf8');

            // below assert will not work without yaml spy
            expect(yaml.load).toHaveBeenCalledWith(mockYamlContent, expect.objectContaining({ listener: expect.any(Function) }));

            const parsedResult = JSON.parse(result);

            expect(parsedResult.length).toBe(2);
          

        });

        test('should process variable expression syntax in YAML file and generate fake data', async () => {

            const mockVariableYamlContent = RecipeMockService.getDoubleExpressionSmallFakerJSMockVariableExpressionMarkup();
            
            jest.spyOn(fs, 'readFileSync').mockReturnValue(mockVariableYamlContent);
            
            // creating yaml.load "spy" to check what is being passed into the load argument
            // this argument should be mockYamlContent as its the mock value used for fs.readFileSync
            jest.spyOn(yaml, 'load');
    
            const fakeTestFile = 'test.yaml';                        
            const result = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile(fakeTestFile);

            expect(fs.readFileSync).toHaveBeenCalledWith(fakeTestFile, 'utf8');

            // below assert will not work without yaml spy
            expect(yaml.load).toHaveBeenCalledWith(mockVariableYamlContent, expect.objectContaining({ listener: expect.any(Function) }));

            const parsedResult = JSON.parse(result);

            expect(parsedResult.length).toBe(1);

        });

    });

    describe('transformFakerJsonDataToCollectionApiFormattedFilesBySObject', () => {

        test('drops every field whose value is a READ ONLY marker, and keeps every other field, a look-alike value included (#685)', () => {

            const recordsByObjectApiName = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(JSON.stringify([
                { object: 'Gizmo__c', id: 1, nickname: 'Gizmo__c_NickName', fields: { Total__c: 'READ ONLY -- formula', Line_Count__c: 'READ ONLY -- roll-up summary', Gizmo_Number__c: 'READ ONLY -- auto number', Notes__c: 'READ ONLY -- because', Quantity__c: '7' } },
                { object: 'Opportunity', id: 1, nickname: 'Opportunity_NickName', fields: { ExpectedRevenue: 'READ ONLY -- set by Salesforce', Name: 'Deal' } }
            ]));

            expect(recordsByObjectApiName.get('Gizmo__c').records).toEqual([
                { attributes: { type: 'Gizmo__c', referenceId: 'Gizmo__c_Reference_1__Gizmo__c_NickName' }, Notes__c: 'READ ONLY -- because', Quantity__c: '7' }
            ]);
            expect(recordsByObjectApiName.get('Opportunity').records).toEqual([
                { attributes: { type: 'Opportunity', referenceId: 'Opportunity_Reference_1__Opportunity_NickName' }, Name: 'Deal' }
            ]);

        });

        test('drops Quote.AccountId, which Salesforce sets from the quote\'s Opportunity, and keeps every other field (#680)', () => {

            const fakerJson = JSON.stringify([
                { object: 'Quote', id: 1, nickname: 'Quote_NickName', fields: { AccountId: 'Opportunity_NickName.AccountId', OpportunityId: 'Opportunity_Reference_1', Name: 'Q-1' } },
                { object: 'Opportunity', id: 1, nickname: 'Opportunity_NickName', fields: { AccountId: 'Account_Reference_1', Name: 'Deal' } }
            ]);

            const recordsByObjectApiName = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakerJson);

            expect(recordsByObjectApiName.get('Quote').records).toEqual([
                { attributes: { type: 'Quote', referenceId: 'Quote_Reference_1__Quote_NickName' }, OpportunityId: 'Opportunity_Reference_1', Name: 'Q-1' }
            ]);
            expect(recordsByObjectApiName.get('Opportunity').records[0].AccountId).toBe('Account_Reference_1');

        });

        test('for OOTB object, should transform faker JSON to collection API format', () => {
                      
            const fakeAccountYamlRecipeObjectStructure = FakerJSExpressionMocker.getFakeAccountYamlRecipeObjectStructure();
            const fakeAccountRecipeYamlContent = JSON.stringify(fakeAccountYamlRecipeObjectStructure);
    
            const actualMappedSObjectApiToRecords = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakeAccountRecipeYamlContent);
        
            expect(actualMappedSObjectApiToRecords.size).toBe(2); 
            
            const accountData = actualMappedSObjectApiToRecords.get('Account');
            expect(accountData).toBeDefined();
            expect(accountData.records.length).toBe(2);
            expect(accountData.records[0].attributes.type).toBe('Account');
            expect(accountData.records[0].attributes.referenceId).toBe('Account_Reference_1__standard_account');
            expect(accountData.records[1].attributes.referenceId).toBe('Account_Reference_2__coolNickname');

            expect(accountData.records[0].Name).toBe('Acme Corp');
            
            const contactData = actualMappedSObjectApiToRecords.get('Contact');
            expect(contactData).toBeDefined();
            expect(contactData.records.length).toBe(1);
            expect(contactData.records[0].attributes.type).toBe('Contact');
            expect(contactData.records[0].FirstName).toBe('John');

        });

        test('for custom object, should transform faker JSON to collection API format', () => {
                      
            const fakeProjectFamilyYamlRecipeObjectStructure = FakerJSExpressionMocker.getFakeCustomProjectFamilyYamlRecipeObjectStructure();
            const projectFamiyRecipeYamlContent = JSON.stringify(fakeProjectFamilyYamlRecipeObjectStructure);
    
            const actualMappedSObjectApiToRecords = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(projectFamiyRecipeYamlContent);
        
            expect(actualMappedSObjectApiToRecords.size).toBe(2); 
            
            const projectFamilyData = actualMappedSObjectApiToRecords.get('Project_Family__c');
            expect(projectFamilyData).toBeDefined();
            expect(projectFamilyData.records.length).toBe(2);
            expect(projectFamilyData.records[0].attributes.type).toBe('Project_Family__c');
            expect(projectFamilyData.records[0].attributes.referenceId).toBe('Project_Family__c_Reference_1__standard_projfam');
            expect(projectFamilyData.records[1].attributes.referenceId).toBe('Project_Family__c_Reference_2__coolNickname');

            const contactData = actualMappedSObjectApiToRecords.get('Contact');
            expect(contactData).toBeDefined();
            expect(contactData.records.length).toBe(1);
            expect(contactData.records[0].attributes.type).toBe('Contact');
            expect(contactData.records[0].FirstName).toBe('John');

        });

    });

    describe('evaluateProvidedYamlPropertyValue', () => {

        test('should evaluate simple faker expression', async () => {

          const testPopulatedVariableToExistingReferenceMapThatShouldNotImpactEvaluatedExpression = {
              Fruit: "Banana",
              Instrument: "Piano"
          };

          const mockedYamlToExistingProcessYaml = FakerJSExpressionMocker. getFakeAccountYamlRecipeObjectStructure();

          const mockAlreadyProcessedYaml:ProcessedYamlWrapper = {
              ObjectPropertyToExistingProcessedYaml: mockedYamlToExistingProcessYaml,
              VariablePropertyToExistingProcessedYaml: testPopulatedVariableToExistingReferenceMapThatShouldNotImpactEvaluatedExpression
          };

          const getFakeValueSpy = jest.spyOn(fakerJSRecipeProcessor, 'getFakeValueFromFakerJSExpression');
          const result = await fakerJSRecipeProcessor.evaluateProvidedYamlPropertyValue(
            "${{ faker.company.name() }}", 
            {}, 
            'Name',
            mockAlreadyProcessedYaml
          );
      
            expect(getFakeValueSpy).toHaveBeenCalledWith(
              "${{ faker.company.name() }}",
              testPopulatedVariableToExistingReferenceMapThatShouldNotImpactEvaluatedExpression
            );

        });
    
        test('should handle dependent picklist values', async () => {
          
            const fieldValues = {
                'Industry': 'Technology'
            };
    
            const mockDependentPicklistExpression = FakerJSExpressionMocker.getExpectedMockYamlDependentPicklistStructure();

            jest.spyOn(faker.helpers, 'arrayElement');
      
            const result = await fakerJSRecipeProcessor.evaluateProvidedYamlPropertyValue(
                mockDependentPicklistExpression, 
                fieldValues, 
                'SubIndustry',
                null
            );
          
            expect(faker.helpers.arrayElement).toHaveBeenCalledWith(['Software', 'Hardware', 'Cloud Services']);
          
        });

        // A FIELD WHOSE RECIPE VALUE IS ONLY A "### TODO" COMMENT LOADS AS null; "in" THREW ON IT, AND ON A NUMBER
        test.each([null, 42, true])('passes a non-string, non-object value %p through unchanged', async (providedYamlPropertyValue) => {

            const result = await fakerJSRecipeProcessor.evaluateProvidedYamlPropertyValue(
                providedYamlPropertyValue,
                {},
                'Dependent__c',
                null
            );

            expect(result).toBe(providedYamlPropertyValue);

        });

    });

    describe('prepareFakerDateSyntax', () => {
        
        test('should transform date_between syntax', () => {
    
          const result = fakerJSRecipeProcessor.prepareFakerDateSyntax(
            "date_between({from: 'today', to: '+30'})"
          );
    
          expect(result).toBe("dateUtils.date_between({from: 'today', to: '+30'})");

        });
    
        test('should transform datetime syntax', () => {
    
          const result = fakerJSRecipeProcessor.prepareFakerDateSyntax(
            "datetime('today')"
          );
    
          expect(result).toBe("dateUtils.datetime('today')");
        });

    });

    describe('dateUtils.parseRelativeDate', () => {

      test('should handle today keyword when no DateTime boolean is provided', () => {

        const mockDate = new Date('2023-01-01');
        jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);
  
        const actualResult = fakerJSRecipeProcessor.dateUtils.parseRelativeDate('today');
        
        const expectedResultForMockedDate = mockDate.toISOString().split("T")[0];
        expect(actualResult).toEqual(expectedResultForMockedDate);

      });

      test('should handle today keyword when DateTime boolean IS provided', () => {

        const mockDate = new Date('2023-01-01T12:00:00Z');
        jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);
  
        const actualResult = fakerJSRecipeProcessor.dateUtils.parseRelativeDate('today', true);
        const expectedResultForMockedDate = mockDate.toISOString();

        expect(actualResult).toEqual(expectedResultForMockedDate);

      });
      
      test('should handle relative days in the future', () => {
          
          let currentDate = new Date();
          const expectedDaysInFuture = 377;

          const futureExpectedDate:Date = new Date(currentDate.setDate(currentDate.getDate() + expectedDaysInFuture));
      
          const parsedDate = fakerJSRecipeProcessor.dateUtils.parseRelativeDate(`+${expectedDaysInFuture}`);
          
          // to focus on just date, parse to ISO string and split off the time element
          const futureExpectedDateTrimmedOfIsoString =  futureExpectedDate.toISOString().split('T')[0];
          expect(parsedDate).toBe(futureExpectedDateTrimmedOfIsoString);

      });

      test('should handle relative days in the past', () => {
          
        let currentDate = new Date();
        const expectedDaysInPast = 15;
        const pastExpectedDate:Date = new Date(currentDate.setDate(currentDate.getDate() - expectedDaysInPast));
    
        const parsedDate = fakerJSRecipeProcessor.dateUtils.parseRelativeDate(`-${expectedDaysInPast}`);
        
        // to focus on just date, parse to ISO string and split off the time element
        const pastExpectedDateTrimmedOfIsoString =  pastExpectedDate.toISOString().split('T')[0];
        expect(parsedDate).toBe(pastExpectedDateTrimmedOfIsoString);

      });

      test('given invalid Javascript date expression, should return value combined with todo to check the date', () => {
        
        const dateExpression = "new Date('2023-01-01')";
        const actualParsedDate = fakerJSRecipeProcessor.dateUtils.parseRelativeDate(dateExpression);
        
        const expectedTodoValue = `${dateExpression} ### TODO: THIS MAY NOT BE A VALID DATE VALUE`;
        expect(actualParsedDate).toBe(expectedTodoValue);

      });

      test('given valid YYYY-MM-DD match with no surrounding characters outside of quotes, should return and stop parsing for relative date', () => {
        
        const dateExpression = "2023-01-01";
        const actualParsedDate = fakerJSRecipeProcessor.dateUtils.parseRelativeDate(dateExpression);
        
        expect(actualParsedDate).toBe(dateExpression);

      });

    });


    describe('buildWhenConditionRegexMatchForControllingField', () => {

      test('should create regex for matching controlling field expressions', () => {
        const regex = fakerJSRecipeProcessor.buildWhenConditionRegexMatchForControllingField();
        
        const testExpression = "${{ Industry == 'Technology' }}";
        const matches = testExpression.match(regex);
        
        expect(matches).not.toBeNull();
        expect(matches[1].trim()).toBe('Industry');
        expect(matches[2].trim()).toBe("'Technology'");

      });

    });

    describe('getFakeValueFromFakerJSExpression', () => {
  
        const emptyVariableToExistingReferencesMap:Record<string, any> = null;
        test('should return original string when no faker syntax is present', async () => {
          const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('plain text', emptyVariableToExistingReferencesMap);
          expect(result).toBe('plain text');
        });

        test('should process multiple faker expressions', async () => {

           const mockImplementation = (code) => {
              if (code === 'faker.person.firstName()') { return 'John';}
              if (code === 'faker.internet.email()') { return 'john@example.com';}
              return '';
            };
          
            jest.spyOn(fakerJSRecipeProcessor, 'getFakerJSExpressionEvaluation').mockImplementation(mockImplementation);
            
            const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('${{faker.person.firstName()}} has email ${{faker.internet.email()}}', emptyVariableToExistingReferencesMap);
            
            expect(fakerJSRecipeProcessor.getFakerJSExpressionEvaluation).toHaveBeenCalledTimes(2);
            expect(result).toBe('John has email john@example.com');

        });
    
        test('should process nested expressions in correct order', async () => {

            const mockImplementation = (code) => {
              if (code === 'faker.person.firstName()') {
                return 'John';
              }
              if (code === 'faker.random.number()') {
                return '42';
              }
              return '';
            };
            
            jest.spyOn(fakerJSRecipeProcessor, 'getFakerJSExpressionEvaluation').mockImplementation(mockImplementation);
            
            const testPopulatedVariableToExistingReferenceMapThatShouldNotImpactEvaluatedExpression = {
              Fruit: "Banana",
              Instrument: "Piano"
            };
            const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('Outer ${{faker.person.firstName()}} with ${{faker.random.number()}}', testPopulatedVariableToExistingReferenceMapThatShouldNotImpactEvaluatedExpression);
            
            expect(fakerJSRecipeProcessor.getFakerJSExpressionEvaluation).toHaveBeenCalledTimes(2);
            expect(result).toBe('Outer John with 42');
          
        }); 
    
        test('should handle whitespace in expressions', async () => {

            jest.spyOn(fakerJSRecipeProcessor, 'getFakerJSExpressionEvaluation').mockReturnValue('John');
            
            const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('Name: ${{  faker.person.firstName()  }}', emptyVariableToExistingReferencesMap);
            
            expect(fakerJSRecipeProcessor.getFakerJSExpressionEvaluation).toHaveBeenCalledWith('faker.person.firstName()');
            expect(result).toBe('Name: John');

        });

        test('should handle variable expression evaluation', async () => {

            jest.spyOn(fakerJSRecipeProcessor, 'getFakerJSExpressionEvaluation').mockReturnValue('John');
            
            const expectedVariableKeyToVariableValueMap:Record<string, any> =  {
                DogName: "Rover"
            };
            const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('Gonna be some kind of value at the end here:: ${{ var.DogName  }}', expectedVariableKeyToVariableValueMap);
            
            expect(fakerJSRecipeProcessor.getFakerJSExpressionEvaluation).toHaveBeenCalledTimes(0);
            expect(result).toBe('Gonna be some kind of value at the end here:: Rover');

        });

        test('Should handle variable expression and process nested expressions in correct order', async () => {

            const mockImplementation = (code) => {
              if (code === 'faker.person.firstName()') {
                return 'Steve';
              }
              if (code === 'faker.random.number()') {
                return '42';
              }
              return '';
            };
            
            const expectedVariableKeyToVariableValueMap:Record<string, any> =  {
                Car: "Toyota",
                Speed: "Fast"
            };

            jest.spyOn(fakerJSRecipeProcessor, 'getFakerJSExpressionEvaluation').mockImplementation(mockImplementation);
            
            const result = await fakerJSRecipeProcessor.getFakeValueFromFakerJSExpression('Sweet ${{faker.person.firstName()}} has a ${{ var.Speed }} car. ${{faker.random.number()}} competitors have been defeated by his ${{ var.Car }}', expectedVariableKeyToVariableValueMap);
            
            expect(fakerJSRecipeProcessor.getFakerJSExpressionEvaluation).toHaveBeenCalledTimes(2);
            expect(result).toBe('Sweet Steve has a Fast car. 42 competitors have been defeated by his Toyota');
          
        }); 

    });

    describe('getExpectedDateRegExPatterns', () => {

        const dateRegExPatterns = fakerJSRecipeProcessor.getExpectedDateRegExPatterns();

        test('thinking', () => {



          const result = fakerJSRecipeProcessor.prepareFakerDateSyntax(
            "date_between({from: 'today', to: '+30'})"
          );

          expect(result).toBe("dateUtils.date_between({from: 'today', to: '+30'})");


        });

    });

    describe('processObjectDeclarationForYamlDocumentItem friends block', () => {

        test('recipe with no friends block produces identical output — no regression', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'plain_account',
                count: 1,
                fields: { Name: 'Acme Corp' }
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Account', entry, processedYamlWrapper
            );

            expect(result.ObjectPropertyToExistingProcessedYaml['Account']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['Account'][0].nickname).toBe('plain_account');
            expect(result.ObjectPropertyToExistingProcessedYaml['Account'][0].fields.Name).toBe('Acme Corp');
            expect(Object.keys(result.ObjectPropertyToExistingProcessedYaml)).toEqual(['Account']);

        });

        test('single-level friends count=1: child nickname is objectType_parentNickname, lookup field unchanged', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'topAccount',
                count: 1,
                fields: { Name: 'Acme Corp' },
                friends: [
                    {
                        object: 'Contact',
                        fields: { FirstName: 'Jane', AccountId: 'topAccount' }
                    }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Account', entry, processedYamlWrapper
            );

            expect(result.ObjectPropertyToExistingProcessedYaml['Account']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['Account'][0].nickname).toBe('topAccount');

            expect(result.ObjectPropertyToExistingProcessedYaml['Contact']).toHaveLength(1);
            const childContact = result.ObjectPropertyToExistingProcessedYaml['Contact'][0];
            expect(childContact.nickname).toBe('Contact_topAccount');
            expect(childContact.fields.AccountId).toBe('topAccount');

        });

        test('count > 1 parent: each iteration gets unique nickname and rewrites child lookup fields', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'multiAccount',
                count: 2,
                fields: { Name: 'Corp Inc' },
                friends: [
                    {
                        object: 'Contact',
                        fields: { FirstName: 'Bob', AccountId: 'multiAccount' }
                    }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Account', entry, processedYamlWrapper
            );

            expect(result.ObjectPropertyToExistingProcessedYaml['Account']).toHaveLength(2);
            expect(result.ObjectPropertyToExistingProcessedYaml['Account'][0].nickname).toBe('multiAccount_1');
            expect(result.ObjectPropertyToExistingProcessedYaml['Account'][1].nickname).toBe('multiAccount_2');

            expect(result.ObjectPropertyToExistingProcessedYaml['Contact']).toHaveLength(2);

            const firstChild = result.ObjectPropertyToExistingProcessedYaml['Contact'][0];
            const secondChild = result.ObjectPropertyToExistingProcessedYaml['Contact'][1];

            expect(firstChild.nickname).toBe('Contact_multiAccount_1');
            expect(firstChild.fields.AccountId).toBe('multiAccount_1');

            expect(secondChild.nickname).toBe('Contact_multiAccount_2');
            expect(secondChild.fields.AccountId).toBe('multiAccount_2');

        });

        test('multi-level nested friends: grandchild lookup rewired to immediate parent generated nickname', async () => {

            // The Contact has an explicit YAML nickname so the Case can reference it.
            // The processor rewrites the Case's ContactId from the Contact's YAML nickname
            // ('child_contact') to the Contact's generated nickname ('Contact_rootAccount').
            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'rootAccount',
                count: 1,
                fields: { Name: 'Root Corp' },
                friends: [
                    {
                        object: 'Contact',
                        nickname: 'child_contact',
                        fields: { FirstName: 'Alice', AccountId: 'rootAccount' },
                        friends: [
                            {
                                object: 'Case',
                                fields: { Subject: 'Support Request', ContactId: 'child_contact' }
                            }
                        ]
                    }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Account', entry, processedYamlWrapper
            );

            expect(result.ObjectPropertyToExistingProcessedYaml['Account']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['Contact']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['Case']).toHaveLength(1);

            const contact = result.ObjectPropertyToExistingProcessedYaml['Contact'][0];
            expect(contact.nickname).toBe('Contact_rootAccount');
            expect(contact.fields.AccountId).toBe('rootAccount');

            const grandchild = result.ObjectPropertyToExistingProcessedYaml['Case'][0];
            expect(grandchild.nickname).toBe('Case_Contact_rootAccount');
            expect(grandchild.fields.ContactId).toBe('Contact_rootAccount');

        });

        test('mixed objects: entries with and without friends all process correctly', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const accountEntry = {
                object: 'Account',
                nickname: 'solo_account',
                count: 1,
                fields: { Name: 'Solo Corp' }
            };

            const opportunityEntry = {
                object: 'Opportunity',
                nickname: 'parent_opp',
                count: 1,
                fields: { Name: 'Big Deal' },
                friends: [
                    {
                        object: 'OpportunityLineItem',
                        fields: { Quantity: '1', OpportunityId: 'parent_opp' }
                    }
                ]
            };

            let result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Account', accountEntry, processedYamlWrapper
            );
            result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem(
                'Opportunity', opportunityEntry, result
            );

            expect(result.ObjectPropertyToExistingProcessedYaml['Account']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['Opportunity']).toHaveLength(1);
            expect(result.ObjectPropertyToExistingProcessedYaml['OpportunityLineItem']).toHaveLength(1);

            const lineItem = result.ObjectPropertyToExistingProcessedYaml['OpportunityLineItem'][0];
            expect(lineItem.nickname).toBe('OpportunityLineItem_parent_opp');
            expect(lineItem.fields.OpportunityId).toBe('parent_opp');

        });

    });

    describe('replaceAncestorNicknameReferencesInFriendFields', () => {

        test('replaces field values that exactly match an ancestor nickname with its effective nickname', () => {

            const fields = { AccountId: 'top_account', Other__c: 'other_parent', Name: 'Some Name', OtherId: 'unrelated' };
            const result = fakerJSRecipeProcessor.replaceAncestorNicknameReferencesInFriendFields(
                fields,
                new Map([['top_account', 'top_account_1'], ['other_parent', 'Other__c_top_account_1']])
            );

            expect(result).toEqual({ AccountId: 'top_account_1', Other__c: 'Other__c_top_account_1', Name: 'Some Name', OtherId: 'unrelated' });

        });

        test('returns fields unchanged when every ancestor keeps its nickname (count=1 case)', () => {

            const fields = { AccountId: 'top_account', Name: 'Corp' };
            const result = fakerJSRecipeProcessor.replaceAncestorNicknameReferencesInFriendFields(
                fields, new Map([['top_account', 'top_account']])
            );

            expect(result).toEqual(fields);

        });

        test('returns empty object when fields is undefined', () => {

            const result = fakerJSRecipeProcessor.replaceAncestorNicknameReferencesInFriendFields(
                undefined, new Map([['top_account', 'top_account_1']])
            );

            expect(result).toEqual({});

        });

        test('does not do partial string replacement — only exact field value matches are replaced', () => {

            const fields = { AccountId: 'top_account_extra', Name: 'top_account', Count__c: 3 };
            const result = fakerJSRecipeProcessor.replaceAncestorNicknameReferencesInFriendFields(
                fields, new Map([['top_account', 'top_account_1']])
            );

            expect(result.AccountId).toBe('top_account_extra');
            expect(result.Name).toBe('top_account_1');
            expect(result.Count__c).toBe(3);

        });

        test('a nickname that names an Object.prototype member is matched only as a nickname', () => {

            const fields = { AccountId: '__proto__', Name: 'constructor' };
            const result = fakerJSRecipeProcessor.replaceAncestorNicknameReferencesInFriendFields(
                fields, new Map([['__proto__', 'Account_1']])
            );

            expect(result.AccountId).toBe('Account_1');
            expect(result.Name).toBe('constructor');

        });

    });

    describe('friends lookups to ancestors above the direct parent (#46)', () => {

        test('a grandchild lookup to the TOP parent resolves to the top parent iteration it was generated under', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'Account_NickName',
                count: 2,
                fields: { Name: 'Top Corp' },
                friends: [
                    {
                        object: 'Other__c',
                        nickname: 'Other__c_NickName',
                        count: 1,
                        fields: { Account__c: 'Account_NickName' },
                        friends: [
                            {
                                object: 'OtherChildObject__c',
                                nickname: 'OtherChildObject__c_NickName',
                                count: 2,
                                fields: { Other__c: 'Other__c_NickName', Account__c: 'Account_NickName' }
                            }
                        ]
                    }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Account', entry, processedYamlWrapper);

            expect(result.ObjectPropertyToExistingProcessedYaml['Account'].map(account => account.nickname)).toEqual(['Account_NickName_1', 'Account_NickName_2']);
            expect(result.ObjectPropertyToExistingProcessedYaml['Other__c'].map(other => [other.nickname, other.fields.Account__c])).toEqual([
                ['Other__c_Account_NickName_1', 'Account_NickName_1'],
                ['Other__c_Account_NickName_2', 'Account_NickName_2']
            ]);
            expect(result.ObjectPropertyToExistingProcessedYaml['OtherChildObject__c'].map(grandchild => [grandchild.fields.Other__c, grandchild.fields.Account__c])).toEqual([
                ['Other__c_Account_NickName_1', 'Account_NickName_1'],
                ['Other__c_Account_NickName_1', 'Account_NickName_1'],
                ['Other__c_Account_NickName_2', 'Account_NickName_2'],
                ['Other__c_Account_NickName_2', 'Account_NickName_2']
            ]);

        });

        test('the nearer ancestor wins when two ancestors share a YAML nickname', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'shared',
                count: 2,
                fields: {},
                friends: [
                    {
                        object: 'Contact',
                        nickname: 'shared',
                        count: 1,
                        fields: {},
                        friends: [ { object: 'Case', fields: { ParentRef__c: 'shared' } } ]
                    }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Account', entry, processedYamlWrapper);

            expect(result.ObjectPropertyToExistingProcessedYaml['Case'].map(caseRecord => caseRecord.fields.ParentRef__c)).toEqual([
                'Contact_shared_1',
                'Contact_shared_2'
            ]);

        });

    });

    describe('a nested iteration of the same object under a self-lookup (#188)', () => {

        test('each child Account\'s ParentId resolves to the parent iteration it was generated under, with a nickname of its own', async () => {

            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {}
            };

            const entry = {
                object: 'Account',
                nickname: 'Account_NickName',
                count: 2,
                fields: { Name: 'Top Corp', ParentId: null },
                friends: [
                    { object: 'Account', nickname: 'Account_child_NickName', count: 2, fields: { Name: 'Child Corp', ParentId: 'Account_NickName' } }
                ]
            };

            const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Account', entry, processedYamlWrapper);

            expect(result.ObjectPropertyToExistingProcessedYaml['Account'].map(account => [account.fields.Name, account.nickname, account.fields.ParentId])).toEqual([
                ['Top Corp', 'Account_NickName_1', null],
                ['Child Corp', 'Account_Account_NickName_1', 'Account_NickName_1'],
                ['Child Corp', 'Account_Account_NickName_1', 'Account_NickName_1'],
                ['Top Corp', 'Account_NickName_2', null],
                ['Child Corp', 'Account_Account_NickName_2', 'Account_NickName_2'],
                ['Child Corp', 'Account_Account_NickName_2', 'Account_NickName_2']
            ]);

        });

    });

    describe('a lookup to a parent that is not an ancestor resolves once the whole recipe is generated (#189)', () => {

        type GeneratedRecordShape = { id: number, object: string, nickname: string, fields: Record<string, unknown> };

        const generateRecords = async (recipeYaml: string): Promise<GeneratedRecordShape[]> => {
            jest.spyOn(fs, 'readFileSync').mockReturnValueOnce(recipeYaml);
            return JSON.parse(await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile('recipe.yml'));
        };
        const recordsOf = (generatedRecords: GeneratedRecordShape[], objectApiName: string) => generatedRecords.filter(generatedRecord => generatedRecord.object === objectApiName);

        test('a child written BEFORE its parent resolves round-robin to the parent\'s records, each renamed so the insert can tell them apart', async () => {

            const generatedRecords = await generateRecords([
                '- object: Order_Item__c',
                '  nickname: Order_Item__c_NickName',
                '  count: 4',
                '  fields:',
                '    Product__c: Product__c_NickName',
                '- object: Product__c',
                '  nickname: Product__c_NickName',
                '  count: 3',
                '  fields:',
                '    Name: Widget'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'Product__c').map(product => product.nickname)).toEqual(['Product__c_NickName_1', 'Product__c_NickName_2', 'Product__c_NickName_3']);
            expect(recordsOf(generatedRecords, 'Order_Item__c').map(orderItem => orderItem.fields.Product__c)).toEqual([
                'Product__c_NickName_1', 'Product__c_NickName_2', 'Product__c_NickName_3', 'Product__c_NickName_1'
            ]);
            // NOTHING NAMES THE ITEMS, SO THEY KEEP THE NICKNAME THEY SHARE
            expect(recordsOf(generatedRecords, 'Order_Item__c').map(orderItem => orderItem.nickname)).toEqual(Array(4).fill('Order_Item__c_NickName'));

        });

        test('a parent generated under friends: resolves to the records it generated there, whatever its count and nesting', async () => {

            const generatedRecords = await generateRecords([
                '- object: Account',
                '  nickname: Account_NickName',
                '  count: 2',
                '  fields:',
                '    Name: Acme',
                '  friends:',
                '    - object: MegaMapMadness__c',
                '      nickname: MegaMapMadness__c_NickName',
                '      count: 1',
                '      fields:',
                '        Account__c: Account_NickName',
                '- object: MasterDetailMadness__c',
                '  nickname: MasterDetailMadness__c_NickName',
                '  count: 3',
                '  fields:',
                '    MD_MegaMapMadness__c: MegaMapMadness__c_NickName'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'MegaMapMadness__c').map(megaMap => [megaMap.nickname, megaMap.fields.Account__c])).toEqual([
                ['MegaMapMadness__c_Account_NickName_1', 'Account_NickName_1'],
                ['MegaMapMadness__c_Account_NickName_2', 'Account_NickName_2']
            ]);
            expect(recordsOf(generatedRecords, 'MasterDetailMadness__c').map(masterDetail => masterDetail.fields.MD_MegaMapMadness__c)).toEqual([
                'MegaMapMadness__c_Account_NickName_1', 'MegaMapMadness__c_Account_NickName_2', 'MegaMapMadness__c_Account_NickName_1'
            ]);

        });

        test('an ancestor reference keeps the record it was generated under, and only the other lookup is spread', async () => {

            const generatedRecords = await generateRecords([
                '- object: Product__c',
                '  nickname: Product__c_NickName',
                '  count: 2',
                '  fields:',
                '    Name: Widget',
                '- object: Order__c',
                '  nickname: Order__c_NickName',
                '  count: 2',
                '  fields:',
                '    Name: Order',
                '  friends:',
                '    - object: Order_Item__c',
                '      nickname: Order_Item__c_NickName',
                '      count: 3',
                '      fields:',
                '        Order__c: Order__c_NickName',
                '        Product__c: Product__c_NickName'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'Order_Item__c').map(orderItem => [orderItem.fields.Order__c, orderItem.fields.Product__c])).toEqual([
                ['Order__c_NickName_1', 'Product__c_NickName_1'],
                ['Order__c_NickName_1', 'Product__c_NickName_2'],
                ['Order__c_NickName_1', 'Product__c_NickName_1'],
                ['Order__c_NickName_2', 'Product__c_NickName_2'],
                ['Order__c_NickName_2', 'Product__c_NickName_1'],
                ['Order__c_NickName_2', 'Product__c_NickName_2']
            ]);

        });

        test('the same recipe resolves the same way every run', async () => {

            const recipeYaml = [
                '- object: Product__c',
                '  nickname: Product__c_NickName',
                '  count: 3',
                '  fields:',
                '    Name: Widget',
                '- object: Order_Item__c',
                '  nickname: Order_Item__c_NickName',
                '  count: 5',
                '  fields:',
                '    Product__c: Product__c_NickName'
            ].join('\n');

            expect(await generateRecords(recipeYaml)).toEqual(await generateRecords(recipeYaml));

        });

        test('a record is never pointed at itself, and a nickname with no other record is left as written', async () => {

            const generatedRecords = await generateRecords([
                '- object: Account',
                '  nickname: Account_NickName',
                '  count: 1',
                '  fields:',
                '    ParentId: Account_NickName',
                '- object: Case',
                '  nickname: Case_NickName',
                '  count: 3',
                '  fields:',
                '    ParentId: Case_NickName'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'Account').map(account => [account.nickname, account.fields.ParentId])).toEqual([['Account_NickName', 'Account_NickName']]);
            expect(recordsOf(generatedRecords, 'Case').map(caseRecord => [caseRecord.nickname, caseRecord.fields.ParentId])).toEqual([
                ['Case_NickName_1', 'Case_NickName_2'],
                ['Case_NickName_2', 'Case_NickName_3'],
                ['Case_NickName_3', 'Case_NickName_1']
            ]);

        });

        test('a renamed record never takes a nickname another record already holds', async () => {

            const generatedRecords = await generateRecords([
                '- object: Product__c',
                '  nickname: Product__c_NickName_1',
                '  count: 1',
                '  fields:',
                '    Name: Taken',
                '- object: Product__c',
                '  nickname: Product__c_NickName',
                '  count: 2',
                '  fields:',
                '    Name: Widget',
                '- object: Order_Item__c',
                '  nickname: Order_Item__c_NickName',
                '  count: 2',
                '  fields:',
                '    Product__c: Product__c_NickName'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'Product__c').map(product => product.nickname)).toEqual(['Product__c_NickName_1', 'Product__c_NickName_2', 'Product__c_NickName_3']);
            expect(recordsOf(generatedRecords, 'Order_Item__c').map(orderItem => orderItem.fields.Product__c)).toEqual(['Product__c_NickName_2', 'Product__c_NickName_3']);

        });

        test('a value that names no nickname, a TODO and a record with no nickname are left alone', async () => {

            const generatedRecords = await generateRecords([
                '- object: Product__c',
                '  count: 2',
                '  fields:',
                '    Name: Widget',
                '- object: Order_Item__c',
                '  nickname: Order_Item__c_NickName',
                '  count: 1',
                '  fields:',
                '    Product__c: ### TODO -- REFERENCE ID REQUIRED -- Product__c',
                '    Description__c: Product__c_NickName',
                '    Quantity__c: 3'
            ].join('\n'));

            expect(recordsOf(generatedRecords, 'Order_Item__c')[0].fields).toEqual({ Product__c: null, Description__c: 'Product__c_NickName', Quantity__c: 3 });
            expect(recordsOf(generatedRecords, 'Product__c').map(product => product.nickname)).toEqual([undefined, undefined]);

        });

        test('resolves 100k references to 10k parent records in linear time', () => {

            const parentContexts = Array.from({ length: 10000 }, (unused, recordIndex) => ({
                record: { id: recordIndex + 1, object: 'Product__c', nickname: `Product__c_NickName_${recordIndex + 1}`, fields: { Name: 'Widget' } },
                yamlNickname: 'Product__c_NickName',
                ancestorResolvedFieldNames: new Set<string>()
            }));
            const childContexts = Array.from({ length: 100000 }, (unused, recordIndex) => ({
                record: { id: recordIndex + 1, object: 'Order_Item__c', nickname: 'Order_Item__c_NickName', fields: { Product__c: 'Product__c_NickName' } as Record<string, unknown> },
                yamlNickname: 'Order_Item__c_NickName',
                ancestorResolvedFieldNames: new Set<string>()
            }));
            const processedYamlWrapper: ProcessedYamlWrapper = {
                ObjectPropertyToExistingProcessedYaml: {},
                VariablePropertyToExistingProcessedYaml: {},
                GeneratedRecordContexts: [...parentContexts, ...childContexts]
            };

            const startedAt = Date.now();
            fakerJSRecipeProcessor.resolveNonAncestorNicknameReferences(processedYamlWrapper);

            // THE QUADRATIC PASS THIS REPLACED TOOK ~13 s HERE
            expect(Date.now() - startedAt).toBeLessThan(3000);
            expect(childContexts[0].record.fields.Product__c).toBe('Product__c_NickName_1');
            expect(childContexts[10000].record.fields.Product__c).toBe('Product__c_NickName_1');
            expect(childContexts[99999].record.fields.Product__c).toBe('Product__c_NickName_10000');

        });

        test('a wrapper that generated nothing resolves nothing', () => {

            const processedYamlWrapper: ProcessedYamlWrapper = { ObjectPropertyToExistingProcessedYaml: {}, VariablePropertyToExistingProcessedYaml: {} };

            expect(() => fakerJSRecipeProcessor.resolveNonAncestorNicknameReferences(processedYamlWrapper)).not.toThrow();
            expect(processedYamlWrapper.ObjectPropertyToExistingProcessedYaml).toEqual({});

        });

    });

    describe('buildRecipeDataStructureSummary', () => {

        test('flat recipe with no friends produces correct totals', () => {

            const parsedYaml = [
                { object: 'Account', count: 5, fields: {} },
                { object: 'Contact', count: 10, fields: {} }
            ];

            const summary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary(parsedYaml);

            expect(summary).toContain('Account: 5 total');
            expect(summary).toContain('Contact: 10 total');
            expect(summary).toContain('Total records: 15');

        });

        test('recipe with friends block shows per-parent and total counts', () => {

            const parsedYaml = [
                {
                    object: 'Account',
                    count: 2,
                    fields: {},
                    friends: [
                        { object: 'Contact', count: 5, fields: {} }
                    ]
                }
            ];

            const summary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary(parsedYaml);

            expect(summary).toContain('Account: 2 total');
            expect(summary).toContain('Contact: 5 per parent');
            expect(summary).toContain('10 total');
            expect(summary).toContain('Total records: 12');

        });

        test('nested friends produce correct cascading totals', () => {

            const parsedYaml = [
                {
                    object: 'Account',
                    count: 2,
                    fields: {},
                    friends: [
                        {
                            object: 'Contact',
                            count: 3,
                            fields: {},
                            friends: [
                                { object: 'Case', count: 4, fields: {} }
                            ]
                        }
                    ]
                }
            ];

            const summary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary(parsedYaml);

            expect(summary).toContain('Account: 2 total');
            expect(summary).toContain('Contact: 3 per parent');
            expect(summary).toContain('6 total');
            expect(summary).toContain('Case: 4 per parent');
            expect(summary).toContain('24 total');
            expect(summary).toContain('Total records: 32');

        });

    });


});

/*
    #155. The generator writes a dependent picklist's controlling value as an ESCAPED single-quoted
    string, because the value is untrusted. The processor must read that literal back to exactly
    the value, or the right choice is never selected at run time.
*/
describe('FakerJSRecipeProcessor reads an escaped when: condition', () => {

    const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();
    const fakerJSRecipeFakerService = new FakerJSRecipeFakerService();
    const everyPicklistValue: Array<[string, string]> = [
        ...HOSTILE_PICKLIST_VALUES,
        ...ORDINARY_PICKLIST_VALUES.map((ordinaryValue): [string, string] => [ordinaryValue, ordinaryValue])
    ];

    const loadGeneratedDependentPicklist = (controllingValueToDependentValues: Record<string, string[]>): unknown => {
        const recipeValue = fakerJSRecipeFakerService.buildDependentPicklistRecipeFakerValue(controllingValueToDependentValues, {}, 'Controlling__c', 'Dependent__c');
        const loadedRecipe = yaml.load(`- object: Example__c\n  fields:\n    Dependent__c: ${recipeValue}\n`) as Array<{ fields: Record<string, unknown> }>;
        return loadedRecipe[0].fields['Dependent__c'];
    };

    test.each(everyPicklistValue)('selects the choice written for %p, and no other', (unusedDescription, picklistValue) => {

        const loadedDependentPicklist = loadGeneratedDependentPicklist({
            'a decoy that sorts first': ['decoy'],
            [picklistValue]: ['selected'],
            [`${picklistValue} `]: ['decoy that differs by a space']
        });

        const selectedValue = fakerJSRecipeProcessor.evaluateDependentPicklistFakerJSExpression(loadedDependentPicklist, { 'Controlling__c': picklistValue }, 'Dependent__c');

        expect(selectedValue).toBe('selected');

    });

    describe('parseWhenCondition', () => {

        test('reads the field and the unescaped value of a single- or double-quoted literal', () => {

            expect(fakerJSRecipeProcessor.parseWhenCondition("${{ Genre__c == 'Rock \\'n\\' Roll' }}"))
                .toEqual({ controllingFieldApiName: 'Genre__c', controllingValue: "Rock 'n' Roll" });
            expect(fakerJSRecipeProcessor.parseWhenCondition('${{ Industry == "Technology" }}'))
                .toEqual({ controllingFieldApiName: 'Industry', controllingValue: 'Technology' });
            expect(fakerJSRecipeProcessor.parseWhenCondition("${{ F == 'a\\}\\}b\\x20\\u2028\\r\\n\\\\' }}"))
                .toEqual({ controllingFieldApiName: 'F', controllingValue: 'a}}b \u2028\r\n\\' });

        });

        test('falls back to the original reading for a condition that is not one quoted literal', () => {

            expect(fakerJSRecipeProcessor.parseWhenCondition('${{ Industry == Technology }}'))
                .toEqual({ controllingFieldApiName: 'Industry', controllingValue: 'Technology' });

        });

        test('answers null for anything that is not a condition', () => {

            expect(fakerJSRecipeProcessor.parseWhenCondition('no condition here')).toBeNull();
            expect(fakerJSRecipeProcessor.parseWhenCondition(undefined)).toBeNull();
            expect(fakerJSRecipeProcessor.parseWhenCondition({ when: 'x' })).toBeNull();

        });

    });

    describe('unescapeJavaScriptStringLiteralContent', () => {

        test('inverts what the generator escapes, and reads an unknown escape as its character, as JavaScript does', () => {

            expect(FakerJSRecipeProcessor.unescapeJavaScriptStringLiteralContent('\\`\\\'\\"\\$\\{\\}\\t\\b\\f\\v\\0\\q\\u{1F600}'))
                .toBe('`\'"${}\t\b\f\v\0q\u{1F600}');

        });

        test('leaves a code point escape past U+10FFFF as written rather than throwing', () => {

            expect(FakerJSRecipeProcessor.unescapeJavaScriptStringLiteralContent('a\\u{FFFFFFF}b')).toBe('a\\u{FFFFFFF}b');
            expect(fakerJSRecipeProcessor.parseWhenCondition("${{ F == 'a\\u{FFFFFFF}' }}"))
                .toEqual({ controllingFieldApiName: 'F', controllingValue: 'a\\u{FFFFFFF}' });

        });

    });

});

/*
    #194 review: two friends of ONE object type under one parent -- two record type blocks of a nested
    child -- were both given the generated nickname <Object>_<parent nickname>. Their records shared a
    nickname and a referenceId, and the insert resolves a nickname to the FIRST record holding it, so
    a reference to the second block landed on the first block's record.
*/
describe('FakerJSRecipeProcessor gives sibling friends of one object type distinct nicknames (#194)', () => {

    const recipeWithTwoContactBlocks = [
        '- object: Account',
        '  nickname: Account_NickName',
        '  count: 2',
        '  fields:',
        '    Name: Acme',
        '  friends:',
        '    - object: Contact',
        '      nickname: Contact_Buyer_NickName',
        '      count: 1',
        '      fields:',
        '        LastName: Buyer',
        '        AccountId: Account_NickName',
        '    - object: Contact',
        '      nickname: Contact_Seller_NickName',
        '      count: 1',
        '      fields:',
        '        LastName: Seller',
        '        AccountId: Account_NickName',
        '- object: Opportunity',
        '  nickname: Opportunity_NickName',
        '  count: 2',
        '  fields:',
        '    Name: Deal',
        '    Contact__c: Contact_Seller_NickName',
        ''
    ].join('\n');

    type GeneratedRecordJson = { object: string, nickname: string, fields: Record<string, string> };

    test('every Contact record has its own nickname and referenceId, and a reference to the second block resolves to its records', async () => {

        jest.spyOn(fs, 'readFileSync').mockReturnValue(recipeWithTwoContactBlocks);
        const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();

        const fakerJson = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile('recipe.yml');
        const generatedRecords = JSON.parse(fakerJson) as GeneratedRecordJson[];
        const contactRecords = generatedRecords.filter(generatedRecord => generatedRecord.object === 'Contact');
        const sellerNicknames = contactRecords.filter(contactRecord => contactRecord.fields.LastName === 'Seller').map(contactRecord => contactRecord.nickname);
        const contactReferenceIds = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakerJson).get('Contact').records
            .map(contactRecord => contactRecord.attributes.referenceId);

        expect(contactRecords).toHaveLength(4);
        expect(new Set(contactRecords.map(contactRecord => contactRecord.nickname)).size).toBe(4);
        expect(new Set(contactReferenceIds).size).toBe(4);
        generatedRecords.filter(generatedRecord => generatedRecord.object === 'Opportunity').forEach(opportunityRecord => {
            expect(sellerNicknames).toContain(opportunityRecord.fields.Contact__c);
        });

    });

    test('a single friend of an object type keeps the <Object>_<parent nickname> it always had', async () => {

        jest.spyOn(fs, 'readFileSync').mockReturnValue([
            '- object: Account',
            '  nickname: Account_NickName',
            '  count: 1',
            '  fields:',
            '    Name: Acme',
            '  friends:',
            '    - object: Contact',
            '      nickname: Contact_NickName',
            '      count: 1',
            '      fields:',
            '        LastName: Only',
            ''
        ].join('\n'));

        const generatedRecords = JSON.parse(await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile('recipe.yml')) as GeneratedRecordJson[];

        expect(generatedRecords.find(generatedRecord => generatedRecord.object === 'Contact').nickname).toBe('Contact_Account_NickName');

    });

});

/*
    #622: with every record type block carrying its own copy of the children, the second Account
    block's Contacts are a friend copy under their own YAML nickname, wired to their own block. The
    recipe below is the shape RelationshipService writes for it.
*/
describe('FakerJSRecipeProcessor resolves each copy of the children to its own record type block (#622)', () => {

    const recipeWithAChildCopyPerBlock = [
        '- object: Account',
        '  nickname: Account_Business_NickName',
        '  count: 2',
        '  fields:',
        '    Name: Business',
        '  friends:',
        '    - object: Contact',
        '      nickname: Contact_NickName',
        '      count: 1',
        '      fields:',
        '        LastName: Business',
        '        AccountId: Account_Business_NickName',
        '- object: Account',
        '  nickname: Account_Partner_NickName',
        '  count: 2',
        '  fields:',
        '    Name: Partner',
        '  friends:',
        '    - object: Contact',
        '      nickname: Contact_Account_Partner_NickName',
        '      count: 1',
        '      fields:',
        '        LastName: Partner',
        '        AccountId: Account_Partner_NickName',
        ''
    ].join('\n');

    type GeneratedRecordJson = { object: string, nickname: string, fields: Record<string, string> };

    test('every Contact names an Account record of its own block, and every record has its own referenceId', async () => {

        jest.spyOn(fs, 'readFileSync').mockReturnValue(recipeWithAChildCopyPerBlock);
        const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();

        const fakerJson = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile('recipe.yml');
        const generatedRecords = JSON.parse(fakerJson) as GeneratedRecordJson[];
        const accountNameByNickname = new Map(generatedRecords.filter(generatedRecord => generatedRecord.object === 'Account')
            .map(accountRecord => [accountRecord.nickname, accountRecord.fields.Name]));
        const contactRecords = generatedRecords.filter(generatedRecord => generatedRecord.object === 'Contact');
        const collectionsByObject = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakerJson);
        const referenceIds = ['Account', 'Contact'].flatMap(objectApiName => collectionsByObject.get(objectApiName).records.map(record => record.attributes.referenceId));

        expect(contactRecords.map(contactRecord => [contactRecord.fields.LastName, accountNameByNickname.get(contactRecord.fields.AccountId)])).toEqual([
            ['Business', 'Business'], ['Business', 'Business'], ['Partner', 'Partner'], ['Partner', 'Partner']
        ]);
        expect(new Set(contactRecords.map(contactRecord => contactRecord.fields.AccountId)).size).toBe(4);
        expect(new Set(referenceIds).size).toBe(referenceIds.length);

    });

});

/*
    Generate Treecipe writes an object's fields in file-name order, so a dependent picklist is often
    written BEFORE its controlling field (DependentPicklist__c before Picklist__c). The processor has to
    evaluate the controller first, or every record of the object fails with "not found in existing
    field evaluations".
*/
describe('FakerJSRecipeProcessor evaluates a dependent picklist after its controlling field', () => {

    const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();
    const fakerJSRecipeFakerService = new FakerJSRecipeFakerService();

    const countryToRegion: Record<string, string[]> = { 'US': ['West', 'East'], 'CA': ['Prairies'] };
    const regionToCity: Record<string, string[]> = { 'West': ['Seattle'], 'East': ['Boston'], 'Prairies': ['Regina'] };

    const loadFieldsWrittenBeforeTheirControllers = (): Record<string, unknown> => {
        const cityValue = fakerJSRecipeFakerService.buildDependentPicklistRecipeFakerValue(regionToCity, {}, 'Region__c', 'City__c');
        const regionValue = fakerJSRecipeFakerService.buildDependentPicklistRecipeFakerValue(countryToRegion, {}, 'Country__c', 'Region__c');
        const recipe = [
            '- object: Example__c',
            '  count: 25',
            '  fields:',
            `    City__c: ${cityValue}`,
            '    Name: ${{ faker.company.name() }}',
            `    Region__c: ${regionValue}`,
            '    Country__c: ${{ faker.helpers.arrayElement([`US`,`CA`]) }}',
            ''
        ].join('\n');
        const loadedRecipe = yaml.load(recipe) as Array<{ fields: Record<string, unknown> }>;
        return loadedRecipe[0].fields;
    };

    test('a chain written dependent-first generates every record with values its controllers allow', async () => {

        const fields = loadFieldsWrittenBeforeTheirControllers();
        const processedYamlWrapper: ProcessedYamlWrapper = { ObjectPropertyToExistingProcessedYaml: {}, VariablePropertyToExistingProcessedYaml: {} };

        const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Example__c', { nickname: 'Example__c_NickName', count: 25, fields }, processedYamlWrapper);

        const generatedRecords = result.ObjectPropertyToExistingProcessedYaml['Example__c'];
        expect(generatedRecords).toHaveLength(25);
        generatedRecords.forEach(generatedRecord => {
            const { Country__c: country, Region__c: region, City__c: city } = generatedRecord.fields;
            expect(countryToRegion[country]).toContain(region);
            expect(regionToCity[region]).toContain(city);
        });

    });

    test('the generated record keeps the fields in recipe order', async () => {

        const fields = loadFieldsWrittenBeforeTheirControllers();
        const processedYamlWrapper: ProcessedYamlWrapper = { ObjectPropertyToExistingProcessedYaml: {}, VariablePropertyToExistingProcessedYaml: {} };

        const result = await fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Example__c', { nickname: 'Example__c_NickName', fields }, processedYamlWrapper);

        expect(Object.keys(result.ObjectPropertyToExistingProcessedYaml['Example__c'][0].fields)).toEqual(['City__c', 'Name', 'Region__c', 'Country__c']);

    });

    test('a recipe Generate Treecipe wrote, with DependentPicklist__c before Picklist__c, generates', async () => {

        const recipeFilePath = path.resolve(__dirname, '../../../RecipeCockpitService/tests/mocks/recipeWriter/recipe-fakerjs--RelationshipTree_1.yml');

        const generatedRecords = JSON.parse(await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile(recipeFilePath));

        const everythingRecords = generatedRecords.filter(generatedRecord => generatedRecord.object === 'Example_Everything__c');
        expect(everythingRecords.length).toBeGreaterThan(0);
        everythingRecords.forEach(everythingRecord => {
            expect(everythingRecord.fields.Picklist__c).toEqual(expect.any(String));
            expect(everythingRecord.fields.DependentPicklist__c).toEqual(expect.any(String));
            expect(everythingRecord.fields.SuperDependent__c).toEqual(expect.any(String));
        });

    });

    describe('orderFieldNamesControllingPicklistsFirst', () => {

        test('moves each controller ahead of its dependents, transitively, and leaves the rest in place', () => {

            expect(fakerJSRecipeProcessor.orderFieldNamesControllingPicklistsFirst(loadFieldsWrittenBeforeTheirControllers()))
                .toEqual(['Country__c', 'Region__c', 'City__c', 'Name']);

        });

        test('returns the recipe order when no dependent picklist names a field of the block', () => {

            const fields = loadFieldsWrittenBeforeTheirControllers();
            delete fields['Country__c'];
            delete fields['Region__c'];

            expect(fakerJSRecipeProcessor.orderFieldNamesControllingPicklistsFirst(fields)).toEqual(['City__c', 'Name']);

        });

        test('a cycle lists every field once', () => {

            const fields = {
                A__c: { if: [{ choice: { when: "${{ B__c == 'x' }}", pick: { random_choice: ['y'] } } }] },
                B__c: { if: [{ choice: { when: "${{ A__c == 'y' }}", pick: { random_choice: ['x'] } } }] },
                Name: 'fixed'
            };

            expect(fakerJSRecipeProcessor.orderFieldNamesControllingPicklistsFirst(fields)).toEqual(['B__c', 'A__c', 'Name']);

        });

        test('a chain far longer than any object allows is ordered without overflowing the stack', () => {

            const chainLength = 50000;
            const fields: Record<string, unknown> = {};
            for ( let fieldIndex = 0; fieldIndex < chainLength - 1; fieldIndex++ ) {
                fields[`F${fieldIndex}__c`] = { if: [{ choice: { when: `\${{ F${fieldIndex + 1}__c == 'x' }}`, pick: { random_choice: ['x'] } } }] };
            }
            fields[`F${chainLength - 1}__c`] = 'x';

            const orderedFieldNames = fakerJSRecipeProcessor.orderFieldNamesControllingPicklistsFirst(fields);

            expect(orderedFieldNames[0]).toBe(`F${chainLength - 1}__c`);
            expect(orderedFieldNames[chainLength - 1]).toBe('F0__c');

        });

        test('a TODO value, which loads as null, and a malformed if: are left in place', () => {

            const fields = { Todo__c: null, Malformed__c: { if: 'not a list' }, Name: 'fixed' };

            expect(fakerJSRecipeProcessor.orderFieldNamesControllingPicklistsFirst(fields)).toEqual(['Todo__c', 'Malformed__c', 'Name']);

        });

    });

    test('a controller evaluated to an empty string is found, not reported missing', () => {

        const dependentValue = { if: [{ choice: { when: "${{ Country__c == 'US' }}", pick: { random_choice: ['West'] } } }] };

        expect(() => fakerJSRecipeProcessor.evaluateDependentPicklistFakerJSExpression(dependentValue, { Country__c: '' }, 'Region__c'))
            .toThrow('no existing matching value for dependent picklist Region__c');
        expect(() => fakerJSRecipeProcessor.evaluateDependentPicklistFakerJSExpression(dependentValue, {}, 'Region__c'))
            .toThrow('Field "Country__c" not found in existing field evaluations');

    });

    test('a controlling field missing from the block still fails, naming the field', async () => {

        jest.spyOn(ErrorHandlingService, 'createFakerExpressionEvaluationErrorCaptureFile').mockImplementation(() => undefined);
        const fields = loadFieldsWrittenBeforeTheirControllers();
        delete fields['Country__c'];
        const processedYamlWrapper: ProcessedYamlWrapper = { ObjectPropertyToExistingProcessedYaml: {}, VariablePropertyToExistingProcessedYaml: {} };

        await expect(fakerJSRecipeProcessor.processObjectDeclarationForYamlDocumentItem('Example__c', { nickname: 'Example__c_NickName', fields }, processedYamlWrapper))
            .rejects.toThrow('Field "Country__c" not found in existing field evaluations');

    });

});

/*
    GHSA-qxc2-j82w-r537 (#784): faker before 10.5.0 resolved a property on a FUNCTION in a
    helpers.fake pattern, so "{{name.constructor(…)}}" reached Function and ran its argument. Run
    against 9.7.0 this payload sets the flag; the faker the extension bundles must refuse it.
*/
describe('the bundled faker refuses the helpers.fake code execution payload (#784)', () => {

    const globalWithPocFlag = globalThis as typeof globalThis & { fakerPocRan?: boolean };
    const rawDefinitionsWithPoc = faker.rawDefinitions as Record<string, unknown>;

    afterEach(() => {
        delete rawDefinitionsWithPoc.treecipePoc;
        delete globalWithPocFlag.fakerPocRan;
    });

    test('a pattern reaching a definition\'s constructor runs none of its argument', () => {

        globalWithPocFlag.fakerPocRan = false;
        rawDefinitionsWithPoc.treecipePoc = () => () => undefined;

        expect(() => faker.helpers.fake('{{treecipePoc.constructor(globalThis.fakerPocRan = true)}}')).toThrow(/Cannot resolve expression/);
        expect(globalWithPocFlag.fakerPocRan).toBe(false);

    });

});
