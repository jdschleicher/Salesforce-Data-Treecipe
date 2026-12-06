import { RecipeService } from "../../RecipeService/RecipeService";
import { XMLMarkupMockService } from "../../XMLProcessingService/tests/mocks/XMLMarkupMockService";
import { XMLFieldDetail } from "../../XMLProcessingService/XMLFieldDetail";

import { RecipeMockService } from "./mocks/RecipeMockService";
import { SnowfakeryRecipeFakerService } from "../../RecipeFakerService.ts/SnowfakeryRecipeFakerService/SnowfakeryRecipeFakerService";
import { FakerJSRecipeFakerService } from "../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService";
import { IPicklistValue } from "../../ObjectInfoWrapper/FieldInfo";
import { MockRecordTypeService } from "../../RecordTypeService/tests/MockRecordTypeService";
import { RecordTypeWrapper } from "../../ObjectInfoWrapper/RecordTypesWrapper";

import * as yaml from 'js-yaml';
import { PythonTestHarness } from "../../RecipeYamlScalar/tests/mocks/PythonTestHarness";

// ONE PROBE FOR THE FILE, NOT ONE PER BACKEND describe.each RUNS
const testRequiringPyYaml = PythonTestHarness.testRequiringModules('yaml');

const hostileFieldApiNamesForValidator = (): string[] => ['A\nB', 'A\rB', 'A\u2028B', 'A: B', '${x}', 'a`b', '', '   ', '_Leading', '1Field', 'Account.Name'];

// USED TO WRITE COMPARE FILES WHEN DEVELOPING TESTS
// import * as fs from 'fs';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined
    },
    Uri: {
        file: (path: string) => ({ fsPath: path })
    }
  }), { virtual: true });


describe('SnowfakeryRecipeService IRecipeService Implementation Shared Intstance Tests', () => {

    const snowFakerService = new SnowfakeryRecipeFakerService();
    let recipeServiceWithSnow = new RecipeService(snowFakerService);  
    const salesforceOOTBFakerMappings:Record<string, Record<string, string>> = recipeServiceWithSnow.getOOTBExpectedObjectToFakerValueMappings();

    describe('getRecipeFakeValueByXMLFieldDetail', () => {

        test('given invalid or not yet handled field type, logs message and returns "FieldType Not Handled Value', () => {

            const fakeFieldTypeValue = "heyooo";
            let fakeXMLFieldDetail: XMLFieldDetail = {
                fieldType: fakeFieldTypeValue,
                apiName: "Fake__c",
                fieldLabel: "Fake",
                xmlMarkup: 'not a real xml markup'
            };
            const expectedRecipeValue = `"### TODO -- FieldType Not Handled -- ${fakeFieldTypeValue} does not exist in this programs Salesforce field map."`;
            const recordTypeNameToRecordTypeXMLMarkup = {};
            const actualRecipeValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(fakeXMLFieldDetail, recordTypeNameToRecordTypeXMLMarkup);
            expect(expectedRecipeValue).toBe(actualRecipeValue);
        });

        test('given expected Picklist XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedPicklistXMLFieldDetail:XMLFieldDetail = XMLMarkupMockService.getPicklistXMLFieldDetail();
            const expectedPicklistSnowfakeryValue = "${{ random_choice('cle', 'eastlake', 'madison', 'mentor', 'wickliffe', 'willoughby') }}";
            const recordTypeNameToRecordTypeXMLMarkup = {};
            const actualPicklistSnowfakeryValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedPicklistXMLFieldDetail, recordTypeNameToRecordTypeXMLMarkup);

            expect(actualPicklistSnowfakeryValue).toBe(expectedPicklistSnowfakeryValue);

        });

         test('given expected Picklist XMLFieldDetail that doesnt have a preset map to picklist values, returns the expected TODO', () => {

            const expectedPicklistXMLFieldDetail:XMLFieldDetail = XMLMarkupMockService.getExpectedStandardValueSetPicklistXMLFieldDetailThatIsntTrackedInValueSetMap();
            const expectedTODOStatement = "### TODO: This picklist field needs manually updated with either a standard value set list or global value set";
            const recordTypeNameToRecordTypeXMLMarkup = {};
            const actualPicklistFakerJSExpression = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedPicklistXMLFieldDetail, recordTypeNameToRecordTypeXMLMarkup);

            expect(actualPicklistFakerJSExpression).toBe(expectedTODOStatement);

        });

        test('given expected Standard Value Set Picklist XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedPicklistXMLFieldDetail:XMLFieldDetail = XMLMarkupMockService.getExpectedStandardValueSetLeadSourcePicklistXMLFieldDetail();
            const expectedPicklistSnowfakeryValue = "${{ random_choice('Web', 'Phone Inquiry', 'Partner Referral', 'Purchased List', 'Other') }}";
            const recordTypeNameToRecordTypeXMLMarkup = {};
            const actualPicklistSnowfakeryValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedPicklistXMLFieldDetail, recordTypeNameToRecordTypeXMLMarkup);

            expect(actualPicklistSnowfakeryValue).toBe(expectedPicklistSnowfakeryValue);

        });

        test('given expected MultiSelect Picklist XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedMultiSelectPicklistXMLFieldDetail:XMLFieldDetail = XMLMarkupMockService.getMultiSelectPicklistXMLFieldDetail();
            const expectedMultiSelectPicklistSnowfakeryValue = "${{ (';').join((fake.random_sample(elements=('chicken', 'chorizo', 'egg', 'fish', 'pork', 'steak', 'tofu')))) }}";
            const recordTypeNameToRecordTypeXMLMarkup = {};
            const actualMultiSelectPicklistSnowfakeryValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedMultiSelectPicklistXMLFieldDetail, recordTypeNameToRecordTypeXMLMarkup);

            expect(actualMultiSelectPicklistSnowfakeryValue).toBe(expectedMultiSelectPicklistSnowfakeryValue);

        });

        test('given expected datetime XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedDatetimeXMLFieldDetail:XMLFieldDetail = XMLMarkupMockService.getDateTimeFieldDetail();
            const expectedDatetimeSnowfakeryValue = '${{ (fake.date_time_between(start_date="-1y", end_date="now")).strftime("%Y-%m-%dT%H:%M:%S.000+0000") }}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};
            const actualDatetimeSnowfakeryValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedDatetimeXMLFieldDetail, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualDatetimeSnowfakeryValue).toBe(expectedDatetimeSnowfakeryValue);

        });

        test('given expected url XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedUrlFieldDetail:XMLFieldDetail = XMLMarkupMockService.getUrlXMLFieldDetail();
            const expectedUrlSnowfakeryValue = '${{fake.url()}}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};
            const actualUrlSnowfakeryValue = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedUrlFieldDetail, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualUrlSnowfakeryValue).toBe(expectedUrlSnowfakeryValue);

        });

        test('given expected phone XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedXMLDetailForPhone:XMLFieldDetail = XMLMarkupMockService.getPhoneXMLFieldDetail();
            const expectedSnowfakeryValueForPhone = '${{fake.phone_number()}}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};   
            const actualSnowfakeryValueForPhone = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedXMLDetailForPhone, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualSnowfakeryValueForPhone).toBe(expectedSnowfakeryValueForPhone);

        });

        test('given expected number XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedXMLDetailForNumber:XMLFieldDetail = XMLMarkupMockService.getNumberXMLFieldDetail();
            const expectedSnowfakeryValueForNumber = '${{fake.random_int(min=0, max=999999999999999999)}}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};

            const actualSnowfakeryValueForNumber = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedXMLDetailForNumber, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualSnowfakeryValueForNumber).toBe(expectedSnowfakeryValueForNumber);

        });

        test('given expected currency XMLFieldDetail, returns the expected snowfakery YAML recipe value', () => {

            const expectedXMLDetailForCurrency:XMLFieldDetail = XMLMarkupMockService.getCurrencyFieldDetail();
            const expectedSnowfakeryValueForCurrency = '${{fake.pydecimal(left_digits=16, right_digits=2, positive=True)}}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};
            const actualSnowfakeryValueForCurrency = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedXMLDetailForCurrency, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualSnowfakeryValueForCurrency).toBe(expectedSnowfakeryValueForCurrency);

        });

        test('given expected text XMLFieldDetail with length, returns the expected snowfakery YAML recipe value with length limit', () => {

            const expectedXMLDetailForTextWithLength:XMLFieldDetail = XMLMarkupMockService.getTextXMLFieldDetailWithLength();
            const expectedSnowfakeryValueForTextWithLength = '${{fake.text(max_nb_chars=50)}}';
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};
            const actualSnowfakeryValueForTextWithLength = recipeServiceWithSnow.getRecipeFakeValueByXMLFieldDetail(expectedXMLDetailForTextWithLength, recordTypeNameByRecordTypeNameToXMLMarkup);

            expect(actualSnowfakeryValueForTextWithLength).toBe(expectedSnowfakeryValueForTextWithLength);

        });

    });

    describe('initiateRecipeByObjectName', () => {

        const objectApiName = "Account";
        let expectedRecipeInitiation = 
`\n- object: ${objectApiName}
  nickname: ${objectApiName}_NickName
  count: 1
  fields:`;

        let fieldsToAddToRecipe = "";
        Object.entries(salesforceOOTBFakerMappings[objectApiName]).forEach(([ootbFieldApiName, expectedOOTBFieldRecipe]) => {
            fieldsToAddToRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(
                fieldsToAddToRecipe, 
                expectedOOTBFieldRecipe, 
                ootbFieldApiName
            );
        });


        test('given OOTB Account object api name and empty recordtype map, the expected initiation recipe properties are returned in a string and RecordTypeId is NOT added to the intial recipe', () => {

            const emptyRecordTypeToPicklistFieldsToAvailablePicklistValuesMap = {};
            const actualRecipeInitiation = recipeServiceWithSnow.initiateRecipeByObjectName(objectApiName, 
                                                            emptyRecordTypeToPicklistFieldsToAvailablePicklistValuesMap,
                                                            salesforceOOTBFakerMappings
                                                        );
            const initialRecipeCombinedWithAccountExpectedFieldsWithoutRecordTypeId = expectedRecipeInitiation + fieldsToAddToRecipe;
            expect(actualRecipeInitiation).toBe(initialRecipeCombinedWithAccountExpectedFieldsWithoutRecordTypeId);

        });

        test('given Accont OOTB object api name and expected mocked recordtype map, the expected initiation recipe properties are returned in a string with an appended RecordTypeId field', () => {

            const expectedRecordTypeMarkup = `\n    RecordTypeId: Account.OneRecType
                    ### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection
                    # Account.TwoRecType`;

            const expectedMockedRecordTypeToPicklistFieldsToAvailablePicklistValuesMap = MockRecordTypeService.getMultipleRecordTypeToFieldToRecordTypeWrapperMap();
            const actualRecipeInitiation = recipeServiceWithSnow.initiateRecipeByObjectName(
                                                                        objectApiName,
                                                                        expectedMockedRecordTypeToPicklistFieldsToAvailablePicklistValuesMap,
                                                                        salesforceOOTBFakerMappings
                                                                    );


            const initialRecipeCombinedWithRecordTypeMarkupAndAccountExpectedFields = expectedRecipeInitiation + expectedRecordTypeMarkup + fieldsToAddToRecipe;
            expect(actualRecipeInitiation).toBe(initialRecipeCombinedWithRecordTypeMarkupAndAccountExpectedFields);

        });

        test('given Custom object api name and expected mocked recordtype map, the expected initiation recipe properties are returned in a string with an appended RecordTypeId field', () => {

            const customFakeObjectName = 'CustomFake__c';

            let expectedRecipeInitiation = 
`\n- object: ${customFakeObjectName}
  nickname: ${customFakeObjectName}_NickName
  count: 1
  fields:`;

            const expectedRecordTypeMarkup = `\n    RecordTypeId: ${customFakeObjectName}.OneRecType
                    ### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection
                    # ${customFakeObjectName}.TwoRecType`;

            const expectedMockedRecordTypeToPicklistFieldsToAvailablePicklistValuesMap = MockRecordTypeService.getMultipleRecordTypeToFieldToRecordTypeWrapperMap();
            const actualRecipeInitiation = recipeServiceWithSnow.initiateRecipeByObjectName(
                                                                        customFakeObjectName,
                                                                        expectedMockedRecordTypeToPicklistFieldsToAvailablePicklistValuesMap,
                                                                        salesforceOOTBFakerMappings
                                                                    );

            const initialRecipeCombinedWithRecordTypeMarkupAndAccountExpectedFields = expectedRecipeInitiation + expectedRecordTypeMarkup;;
            expect(actualRecipeInitiation).toBe(initialRecipeCombinedWithRecordTypeMarkupAndAccountExpectedFields);

        });

    });

    describe('appendFieldRecipeToObjectRecipe', () => {

        test('given existing object recipe string and new recipe value, the resulting updated recipe is returned', () => {

            const initialMarkup = RecipeMockService.getSnowfakeryExpectedEvertyingExampleFullObjectRecipeMarkup();
            const fakeRecipevalue = "${{fake.superduperfakeFirstName}}";
            const fakeFieldApiName = "FirstName__c";
            const fakeFieldRecipeValue = `${fakeFieldApiName}: ${fakeRecipevalue}`;
            const expectedUpdateRecipe = 
    `${initialMarkup}
    ${fakeFieldRecipeValue}`;

            const actualUpdatedRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(initialMarkup, fakeRecipevalue, fakeFieldApiName );

            // THE BELOW FILE CREATION LINES HELP FOR VISUAL FULL FILE COMPARISON AND WHERE ADJUSTMENTS NEED MADE
            // UNCOMMENT FOR TROUBLESHOOTING OR MAKING NEW CHANGES THAT NEED TO BE VERIFIED
            // fs.writeFileSync("appendFieldActual.yaml", actualUpdatedRecipe, { encoding: 'utf8' }); 
            // fs.writeFileSync("appendFieldExpected.yaml", expectedUpdateRecipe, { encoding: 'utf8' });

            expect(actualUpdatedRecipe).toBe(expectedUpdateRecipe);
        });

        test('given existing object recipe with existing fields already appended, a new field property and recipe is added correctly', () => {

            const initialMarkup = RecipeMockService.getFakeInitialObjectRecipeMarkup();
            const firstFakeRecipevalue = "${{fake.superduperfakeFirstName}}";
            const firstFakeFieldApiName = "FirstName__c";
            const firstFakeFieldRecipeValue = `${firstFakeFieldApiName}: ${firstFakeRecipevalue}`;
            const secondFakeRecipeValue = "${{fake.asthefirstbutbetter}}";
            const secondFakeFieldApiName = "SecondLastName__c";
            const secondFakeFieldRecipeValue = `${secondFakeFieldApiName}: ${secondFakeRecipeValue}`;

            
            const expectedUpdateRecipe = 
    `${initialMarkup}
    ${firstFakeFieldRecipeValue}
    ${secondFakeFieldRecipeValue}`;

            const firstUpdatedRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(initialMarkup, firstFakeRecipevalue, firstFakeFieldApiName );
            const secondUpdatedRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(firstUpdatedRecipe, secondFakeRecipeValue, secondFakeFieldApiName );

            // THE BELOW FILE CREATION LINES HELP FOR VISUAL FULL FILE COMPARISON AND WHERE ADJUSTMENTS NEED MADE
            // UNCOMMENT FOR TROUBLESHOOTING OR MAKING NEW CHANGES THAT NEED TO BE VERIFIED
            // fs.writeFileSync("appendFieldActual.yaml", secondUpdatedRecipe, { encoding: 'utf8' }); 
            // fs.writeFileSync("appendFieldExpected.yaml", expectedUpdateRecipe, { encoding: 'utf8' });

            expect(secondUpdatedRecipe).toBe(expectedUpdateRecipe);
        });

        /*
            #120. The api name is a YAML KEY, read from a <fullName> the workspace controls. Anything
            that is not a Salesforce api name is written as one TODO comment line, never as a key.
        */
        const injectedLine = 'Injected__c: ${{ globalThis.__treecipeInjected = true }}';
        const hostileFieldApiNames: Array<[string, string]> = [
            ['a line feed', `A\n    ${injectedLine}\n    Z`],
            ['a carriage return', `A\r    ${injectedLine}\r    Z`],
            ['a carriage return and line feed', `A\r\n    ${injectedLine}\r\n    Z`],
            ['a PyYAML-only line separator', `A\u2028    ${injectedLine}\u2029    Z`],
            ['a PyYAML-only next line', `A\u0085    ${injectedLine}\u0085    Z`],
            ['a colon', 'Name__c: ${{ globalThis.__treecipeInjected = true }}'],
            ['a template interpolation', '${globalThis.__treecipeInjected = true}'],
            ['a backtick', 'a`,globalThis.__treecipeInjected=true,`b'],
            ['a leading digit', '1Field__c'],
            ['a period', 'Account.Name'],
            ['a hyphen', 'Some-Field__c'],
            ['nothing', ''],
            ['only whitespace', '   '],
            ['surrounding whitespace', ' Name__c ']
        ];

        test.each(hostileFieldApiNames)('given an api name carrying %s, writes one TODO line naming it and drops the recipe value', (unusedDescription, hostileFieldApiName) => {

            const initialMarkup = RecipeMockService.getFakeInitialObjectRecipeMarkup();
            const fakeRecipeValue = '${{ fake.RecipeValueThatMustBeDropped }}';

            const actualUpdatedRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(initialMarkup, fakeRecipeValue, hostileFieldApiName);
            const appendedText = actualUpdatedRecipe.slice(initialMarkup.length);

            expect(actualUpdatedRecipe.startsWith(initialMarkup)).toBe(true);
            expect(appendedText.split(/\r\n|\r|\n|\u0085|\u2028|\u2029/)).toEqual(['', expect.stringMatching(/^ {4}### TODO -- FIELD SKIPPED -- api name ".*" is not a valid Salesforce api name/)]);
            expect(appendedText).not.toContain(fakeRecipeValue);
            expect(yaml.load(actualUpdatedRecipe)).toEqual(yaml.load(initialMarkup));

        });

        test('names the skipped api name in the TODO with its line breaks escaped, so a reader can find the field', () => {

            const actualTodo = recipeServiceWithSnow.buildSkippedFieldApiNameTodo(`A\n\r\u2028\u0085Z`);

            expect(actualTodo).toBe(`### TODO -- FIELD SKIPPED -- api name "A\\n\\r\\u2028\\u0085Z" is not a valid Salesforce api name ([A-Za-z][A-Za-z0-9_]*); fix the field's <fullName> and regenerate`);

        });

        test.each([undefined, null])('given a %s api name, writes the TODO rather than throwing', (missingFieldApiName) => {

            const actualTodo = recipeServiceWithSnow.buildSkippedFieldApiNameTodo(missingFieldApiName);

            expect(actualTodo).toContain('api name ""');

        });

        test.each(['Account__c', 'ns__Field__c', 'BillingStreet', 'RecordTypeId', 'Store_Location__Latitude__s', 'X1', 'a'])('given the ordinary api name %s, writes the line byte-identical to "name: value"', (ordinaryFieldApiName) => {

            const initialMarkup = RecipeMockService.getFakeInitialObjectRecipeMarkup();
            const fakeRecipeValue = '${{fake.superduperfakeFirstName}}';

            const actualUpdatedRecipe = recipeServiceWithSnow.appendFieldRecipeToObjectRecipe(initialMarkup, fakeRecipeValue, ordinaryFieldApiName);

            expect(actualUpdatedRecipe).toBe(`${initialMarkup}\n    ${ordinaryFieldApiName}: ${fakeRecipeValue}`);

        });

    });

    describe('isRecipeWritableFieldApiName', () => {

        test.each(['Account__c', 'ns__Field__c', 'BillingStreet', 'X1'])('accepts %s', (fieldApiName) => {
            expect(RecipeService.isRecipeWritableFieldApiName(fieldApiName)).toBe(true);
        });

        test.each([...hostileFieldApiNamesForValidator(), undefined, null, 42])('refuses %p', (fieldApiName) => {
            expect(RecipeService.isRecipeWritableFieldApiName(fieldApiName as string)).toBe(false);
        });

    });

    describe('getDependentPicklistRecipeFakerValue', () => {

        test('given expected XMLDetail expected controllingvalue to options are built and correct snowfakery fake value is returned', () => {
        
            const expectedPicklistFieldDetails:IPicklistValue[] = [
                {
                    picklistOptionApiName: 'tree',
                    label: 'tree',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle', 'eastlake', 'madison', 'willoughby']
                },
                {
                    picklistOptionApiName: 'weed',
                    label: 'weed',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle', 'eastlake', 'madison', 'mentor', 'wickliffe', 'willoughby']
                },
                {
                    picklistOptionApiName: 'mulch',
                    label: 'mulch',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle', 'eastlake', 'willoughby']
                },
                {
                    picklistOptionApiName: 'rocks',
                    label: 'rocks',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle', 'wickliffe']
                },
                {
                    picklistOptionApiName: 'plant',
                    label: 'plant',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['madison', 'mentor']
                }
               
            ];
         
            const expectedXMLFieldDetail:XMLFieldDetail = {
                fieldType : "picklist",
                apiName : "DependentPicklist__c",
                picklistValues : expectedPicklistFieldDetails,
                referenceTo : "",
                fieldLabel : "Dependent Picklist",
                controllingField : "Picklist__c",
                xmlMarkup: XMLMarkupMockService.getDependentPicklistFieldTypeXMLMarkup()
            };
 
            const recordTypeNameByRecordTypeNameToXMLMarkup = {};
            const expectedDependentListFakeValue = RecipeMockService.getMockSnowfakeryDependentPicklistRecipeValueWithoutRecordTypeDetail();
            const actualRecipeValue = recipeServiceWithSnow.getDependentPicklistRecipeFakerValue(
                expectedXMLFieldDetail, 
                recordTypeNameByRecordTypeNameToXMLMarkup
            );

            expect(actualRecipeValue).toBe(expectedDependentListFakeValue);

        });

        test('given no controllingValueToPicklistOptions with record type markup, returns expected dependent picklist faker value', () => {

            const expectedPicklistFieldDetails:IPicklistValue[] = [
                {
                    picklistOptionApiName: 'tree',
                    label: 'tree',
                    default: false
                },
                {
                    picklistOptionApiName: 'weed',
                    label: 'weed',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: []
                },
                {
                    picklistOptionApiName: 'mulch',
                    label: 'mulch',
                    default: false,
                },
                {
                    picklistOptionApiName: 'rocks',
                    label: 'rocks',
                    default: false                
                },
                {
                    picklistOptionApiName: 'plant',
                    label: 'plant',
                    default: false,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: []
                }
               
            ];
         
            const expectedXMLFieldDetail:XMLFieldDetail = {
                fieldType : "picklist",
                apiName : "DependentPicklist__c",
                picklistValues : expectedPicklistFieldDetails,
                referenceTo : "",
                fieldLabel : "Dependent Picklist",
                controllingField : "Picklist__c",
                xmlMarkup : XMLMarkupMockService.getDependentPicklistFieldTypeXMLMarkup()
            };

            const expectedDependentPicklistRecipeValue = recipeServiceWithSnow.getNoValueSettingsToDoRecipeValue(expectedXMLFieldDetail);
            const emptyRecordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper> = {};
            const actualFakerValue = recipeServiceWithSnow.getDependentPicklistRecipeFakerValue(
                expectedXMLFieldDetail,
                emptyRecordTypeApiToRecordTypeWrapperMap,

            );

            expect(actualFakerValue).toBe(expectedDependentPicklistRecipeValue);

        });

    });

    describe('getFakeValueIfExpectedSalesforceFieldType', () => {

        test('given expected fieldToRecipeValueMap and fieldtypes, returns the expected snowfakery YAML recipe value', () => {

            const expectedFieldToRecipeValue = snowFakerService.getMapSalesforceFieldToFakerValue();
            for ( const fieldTypeKey in expectedFieldToRecipeValue ) {
                const recipeValue = expectedFieldToRecipeValue[fieldTypeKey];
                const actualRecipeValue = recipeServiceWithSnow.getFakeValueIfExpectedSalesforceFieldType(fieldTypeKey);
                expect(actualRecipeValue).toBe(recipeValue);
            }

        });

    });

    /*
        This map build is shared by recipe generation and by Apex picklist dependency spec
        generation, so it is asserted directly and not only through its recipe consumer.
    */
    describe('buildControllingValueToPicklistOptions', () => {

        test('given picklist values carrying controlling values, groups the picklist options by controlling value', () => {

            let xmlFieldDetail = new XMLFieldDetail();
            xmlFieldDetail.apiName = 'DependentPicklist__c';
            xmlFieldDetail.controllingField = 'Picklist__c';
            xmlFieldDetail.picklistValues = [
                {
                    picklistOptionApiName: 'tree',
                    label: 'tree',
                    default: false,
                    isActive: true,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle', 'eastlake']
                },
                {
                    picklistOptionApiName: 'weed',
                    label: 'weed',
                    default: false,
                    isActive: true,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle']
                }
            ] as IPicklistValue[];

            const controllingValueToPicklistOptions = RecipeService.buildControllingValueToPicklistOptions(xmlFieldDetail);

            expect(controllingValueToPicklistOptions['cle']).toEqual(['tree', 'weed']);
            expect(controllingValueToPicklistOptions['eastlake']).toEqual(['tree']);

        });

        test('given a picklist option with no controlling values, skips that option without dropping the others', () => {

            let xmlFieldDetail = new XMLFieldDetail();
            xmlFieldDetail.picklistValues = [
                {
                    picklistOptionApiName: 'unmapped',
                    label: 'unmapped',
                    default: false,
                    isActive: true
                },
                {
                    picklistOptionApiName: 'tree',
                    label: 'tree',
                    default: false,
                    isActive: true,
                    controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['cle']
                }
            ] as IPicklistValue[];

            const controllingValueToPicklistOptions = RecipeService.buildControllingValueToPicklistOptions(xmlFieldDetail);

            expect(controllingValueToPicklistOptions).toEqual({ cle: ['tree'] });

        });

        test('given no picklistValues markup, returns an empty map rather than throwing', () => {

            let xmlFieldDetail = new XMLFieldDetail();
            xmlFieldDetail.apiName = 'DependentPicklist__c';
            xmlFieldDetail.controllingField = 'Picklist__c';

            const controllingValueToPicklistOptions = RecipeService.buildControllingValueToPicklistOptions(xmlFieldDetail);

            expect(controllingValueToPicklistOptions).toEqual({});

        });

        /*
            #160. The keys are picklist values, and "constructor" in a {} map read back the inherited
            function (so push threw), while "__proto__" assigned into one replaced the prototype.
        */
        test.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'])('given the controlling value %s, keys it as data', (prototypeMemberName) => {

            let xmlFieldDetail = new XMLFieldDetail();
            xmlFieldDetail.picklistValues = ['first', 'second'].map(picklistOptionApiName => ({
                picklistOptionApiName: picklistOptionApiName,
                label: picklistOptionApiName,
                default: false,
                isActive: true,
                controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: [prototypeMemberName]
            })) as IPicklistValue[];

            const controllingValueToPicklistOptions = RecipeService.buildControllingValueToPicklistOptions(xmlFieldDetail);

            expect(Object.keys(controllingValueToPicklistOptions)).toEqual([prototypeMemberName]);
            expect(Object.getOwnPropertyDescriptor(controllingValueToPicklistOptions, prototypeMemberName).value).toEqual(['first', 'second']);

        });

    });

    describe('buildCompoundComponentApiName', () => {

        test('given a custom compound address field, returns the "__s" suffixed component name off the base name', () => {

            expect(RecipeService.buildCompoundComponentApiName('Site_Address__c', 'Street')).toBe('Site_Address__Street__s');
            expect(RecipeService.buildCompoundComponentApiName('Site_Address__c', 'PostalCode')).toBe('Site_Address__PostalCode__s');

        });

        test('given a namespaced custom compound address field, keeps the namespace prefix on the component', () => {

            expect(RecipeService.buildCompoundComponentApiName('ns__Site_Address__c', 'City')).toBe('ns__Site_Address__City__s');

        });

        test('given a standard compound address field, swaps the "Address" suffix for the component', () => {

            expect(RecipeService.buildCompoundComponentApiName('BillingAddress', 'Street')).toBe('BillingStreet');
            expect(RecipeService.buildCompoundComponentApiName('ShippingAddress', 'PostalCode')).toBe('ShippingPostalCode');
            expect(RecipeService.buildCompoundComponentApiName('MailingAddress', 'Country')).toBe('MailingCountry');

        });

        /*
            Lead's compound field is named "Address" outright, so the empty prefix and the bare
            component names it produces are the correct answer rather than a degenerate case.
        */
        test('given the bare "Address" compound field, returns the unprefixed component names', () => {

            expect(RecipeService.buildCompoundComponentApiName('Address', 'Street')).toBe('Street');
            expect(RecipeService.buildCompoundComponentApiName('Address', 'State')).toBe('State');

        });

    });

    describe('buildCompoundAddressComponentRecipes', () => {

        test('given a custom compound address field, returns one recipe per component with snowfakery values', () => {

            const compoundAddressComponentRecipes = recipeServiceWithSnow.buildCompoundAddressComponentRecipes('Site_Address__c');

            expect(compoundAddressComponentRecipes.map(componentRecipe => componentRecipe.componentApiName)).toEqual([
                'Site_Address__Street__s',
                'Site_Address__City__s',
                'Site_Address__State__s',
                'Site_Address__PostalCode__s',
                'Site_Address__Country__s'
            ]);

            expect(compoundAddressComponentRecipes[0].recipeValue).toBe('${{fake.street_address}}');
            expect(compoundAddressComponentRecipes[3].recipeValue).toBe('${{fake.zipcode}}');

        });

        test('given a standard compound address field, returns the unsuffixed component names', () => {

            const compoundAddressComponentRecipes = recipeServiceWithSnow.buildCompoundAddressComponentRecipes('BillingAddress');

            expect(compoundAddressComponentRecipes.map(componentRecipe => componentRecipe.componentApiName)).toEqual([
                'BillingStreet',
                'BillingCity',
                'BillingState',
                'BillingPostalCode',
                'BillingCountry'
            ]);

        });

        test('every component carries a defined recipe value', () => {

            const compoundAddressComponentRecipes = recipeServiceWithSnow.buildCompoundAddressComponentRecipes('Site_Address__c');

            compoundAddressComponentRecipes.forEach((componentRecipe) => {
                expect(componentRecipe.recipeValue).toBeDefined();
                expect(componentRecipe.recipeValue).not.toBe('');
            });

        });

    });

    describe('buildCompoundNameComponentRecipes', () => {

        test('returns Salutation, FirstName and LastName under their own api names with snowfakery values', () => {

            expect(recipeServiceWithSnow.buildCompoundNameComponentRecipes()).toEqual([
                { componentKey: 'Salutation', componentApiName: 'Salutation', recipeValue: "${{random_choice('Mr.', 'Ms.', 'Mrs.', 'Dr.')}}" },
                { componentKey: 'FirstName', componentApiName: 'FirstName', recipeValue: '${{fake.first_name}}' },
                { componentKey: 'LastName', componentApiName: 'LastName', recipeValue: '${{fake.last_name}}' }
            ]);

        });

    });

    describe('buildCompoundGeolocationComponentRecipes', () => {

        test('given a custom compound geolocation field, returns one recipe per component with snowfakery values', () => {

            const compoundGeolocationComponentRecipes = recipeServiceWithSnow.buildCompoundGeolocationComponentRecipes('Store_Location__c');

            expect(compoundGeolocationComponentRecipes.map(componentRecipe => componentRecipe.componentApiName)).toEqual([
                'Store_Location__Latitude__s',
                'Store_Location__Longitude__s'
            ]);

            expect(compoundGeolocationComponentRecipes[0].recipeValue).toBe('${{fake.latitude}}');
            expect(compoundGeolocationComponentRecipes[1].recipeValue).toBe('${{fake.longitude}}');

        });

        /*
            The components of a standard compound address ARE its geolocation, so the same "Address"
            suffix swap that builds BillingStreet builds the real BillingLatitude/BillingLongitude.
        */
        test('given a standard compound address field, returns the real standard geolocation component names', () => {

            const compoundGeolocationComponentRecipes = recipeServiceWithSnow.buildCompoundGeolocationComponentRecipes('BillingAddress');

            expect(compoundGeolocationComponentRecipes.map(componentRecipe => componentRecipe.componentApiName)).toEqual([
                'BillingLatitude',
                'BillingLongitude'
            ]);

        });

        test('given the bare "Address" compound field, returns the unprefixed component names', () => {

            const compoundGeolocationComponentRecipes = recipeServiceWithSnow.buildCompoundGeolocationComponentRecipes('Address');

            expect(compoundGeolocationComponentRecipes.map(componentRecipe => componentRecipe.componentApiName)).toEqual([
                'Latitude',
                'Longitude'
            ]);

        });

        test('every component carries a defined recipe value', () => {

            const compoundGeolocationComponentRecipes = recipeServiceWithSnow.buildCompoundGeolocationComponentRecipes('Store_Location__c');

            compoundGeolocationComponentRecipes.forEach((componentRecipe) => {
                expect(componentRecipe.recipeValue).toBeDefined();
                expect(componentRecipe.recipeValue).not.toBe('');
            });

        });

        /*
            The compound field itself is never a recipe line, so nothing may still emit the gist link
            that used to stand in for this expansion.
        */
        test('no generated component recipe carries the one pager gist link', () => {

            const compoundGeolocationComponentRecipes = recipeServiceWithSnow.buildCompoundGeolocationComponentRecipes('Store_Location__c');

            compoundGeolocationComponentRecipes.forEach((componentRecipe) => {
                expect(componentRecipe.recipeValue).not.toContain('gist.github.com/jdschleicher/4abfd188a933598833285ee76e560445');
            });

        });

    });

});

/*
    #120, as extended in review: a record type <fullName> and a dependent picklist's <controllingField>
    are metadata NAMES that reach recipe VALUES, where the field-key check alone does not see them.
    Both backends, because every record-type and when: sink is per backend.
*/
describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('metadata names reaching recipe values, with the %s backend', (unusedBackend, createFakerService) => {

    const recipeService = new RecipeService(createFakerService());
    const injectedLine = 'Injected__c: ${{ globalThis.__treecipeInjected = true }}';
    const hostileNames: Array<[string, string]> = [
        ['a line feed', `Evil\n    ${injectedLine}\n    Z`],
        ['a carriage return', `Evil\r    ${injectedLine}\r    Z`],
        ['a PyYAML-only line separator', `Evil\u2028    ${injectedLine}\u2028    Z`],
        ['an expression', "Controlling__c == 'A' or globalThis.__treecipeInjected or Controlling__c"],
        ['nothing but whitespace', '   ']
    ];
    const everyLineBreak = /\r\n|\r|\n|\u0085|\u2028|\u2029/;
    const buildRecordTypeWrapper = (developerName: string): RecordTypeWrapper => ({
        DeveloperName: developerName,
        RecordTypeId: '',
        PicklistFieldSectionsToPicklistDetail: { Controlling__c: ['A'] }
    });

    describe('getDependentPicklistRecipeFakerValue', () => {

        test.each(hostileNames)('given a controlling field carrying %s, writes one comment line and never calls the backend', (unusedDescription, hostileControllingField) => {

            const buildDependentSpy = jest.spyOn(recipeService['fakerService'], 'buildDependentPicklistRecipeFakerValue');
            const dependentFieldDetail: XMLFieldDetail = {
                fieldType: 'Picklist',
                apiName: 'Dependent__c',
                fieldLabel: 'Dependent',
                controllingField: hostileControllingField,
                picklistValues: [{ picklistOptionApiName: 'X', label: 'X', default: false, controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['A'] }],
                xmlMarkup: ''
            };

            const actualRecipeValue = recipeService.getDependentPicklistRecipeFakerValue(dependentFieldDetail, { Valid: buildRecordTypeWrapper('Valid') });
            const objectRecipe = recipeService.appendFieldRecipeToObjectRecipe(RecipeMockService.getFakeInitialObjectRecipeMarkup(), actualRecipeValue, 'Dependent__c');

            expect(buildDependentSpy).not.toHaveBeenCalled();
            expect(actualRecipeValue.split(everyLineBreak)).toHaveLength(1);
            expect(actualRecipeValue).toMatch(/^ ### TODO -- DEPENDENT PICKLIST SKIPPED -- controlling field ".*" is not a valid Salesforce api name .*; fix the <controllingField> of "Dependent__c" and regenerate$/);
            expect((yaml.load(objectRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ Dependent__c: null });

        });

        test('given an ordinary controlling field, builds the dependent picklist through the backend as before', () => {

            const buildDependentSpy = jest.spyOn(recipeService['fakerService'], 'buildDependentPicklistRecipeFakerValue');
            const dependentFieldDetail: XMLFieldDetail = {
                fieldType: 'Picklist',
                apiName: 'Dependent__c',
                fieldLabel: 'Dependent',
                controllingField: 'Controlling__c',
                picklistValues: [{ picklistOptionApiName: 'X', label: 'X', default: false, controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: ['A'] }],
                xmlMarkup: ''
            };

            recipeService.getDependentPicklistRecipeFakerValue(dependentFieldDetail, {});

            expect(buildDependentSpy).toHaveBeenCalledTimes(1);

        });

    });

    describe('initiateRecipeByObjectName', () => {

        test.each(hostileNames)('given a record type developer name carrying %s, lists only the valid record type and writes one comment line for the other', (unusedDescription, hostileDeveloperName) => {

            const recordTypeMap: Record<string, RecordTypeWrapper> = {
                Valid: buildRecordTypeWrapper('Valid'),
                [hostileDeveloperName]: buildRecordTypeWrapper(hostileDeveloperName)
            };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});
            const recipeLines = actualRecipe.split(everyLineBreak);

            expect(recipeLines.filter(recipeLine => recipeLine.includes('Thing__c.'))).toEqual(['    RecordTypeId: Thing__c.Valid']);
            expect(recipeLines.filter(recipeLine => /^ {4}### TODO -- RECORD TYPE SKIPPED -- developer name ".*" is not a valid Salesforce api name/.test(recipeLine))).toHaveLength(1);
            expect((yaml.load(actualRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ RecordTypeId: 'Thing__c.Valid' });

        });

        test('given only invalid record type developer names, writes no RecordTypeId line', () => {

            const hostileDeveloperName = hostileNames[0][1];
            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', { [hostileDeveloperName]: buildRecordTypeWrapper(hostileDeveloperName) }, {});

            expect(actualRecipe).not.toContain('RecordTypeId');
            expect(actualRecipe).toContain('### TODO -- RECORD TYPE SKIPPED');
            expect((yaml.load(actualRecipe) as Array<{ fields: unknown }>)[0].fields).toBeNull();

        });

        test('given only ordinary record type developer names, is byte-identical to the unpartitioned recipe', () => {

            const recordTypeMap = { First: buildRecordTypeWrapper('First'), Second: buildRecordTypeWrapper('Second') };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect(actualRecipe).toBe(`\n- object: Thing__c
  nickname: Thing__c_NickName
  count: 1
  fields:
    RecordTypeId: Thing__c.First
                    ### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection
                    # Thing__c.Second`);

        });

        test('given one record type, the value is that developer name with no TODO and no commented line', () => {

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', { Only: buildRecordTypeWrapper('Only') }, {});

            expect(actualRecipe).toBe(`\n- object: Thing__c
  nickname: Thing__c_NickName
  count: 1
  fields:
    RecordTypeId: Thing__c.Only`);

        });

        test('given several record types, js-yaml loads RecordTypeId as exactly the first developer name', () => {

            const recordTypeMap = { First: buildRecordTypeWrapper('First'), Second: buildRecordTypeWrapper('Second'), Third: buildRecordTypeWrapper('Third') };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect(actualRecipe.split('\n').slice(-3)).toEqual([
                `${' '.repeat(20)}### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection`,
                `${' '.repeat(20)}# Thing__c.Second`,
                `${' '.repeat(20)}# Thing__c.Third`
            ]);
            expect((yaml.load(actualRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ RecordTypeId: 'Thing__c.First' });

        });

        testRequiringPyYaml('given several record types, PyYAML loads RecordTypeId as exactly the first developer name', () => {

            const recordTypeMap = { First: buildRecordTypeWrapper('First'), Second: buildRecordTypeWrapper('Second'), Third: buildRecordTypeWrapper('Third') };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect(PythonTestHarness.loadWithPyYaml([actualRecipe])).toEqual([[{
                object: 'Thing__c',
                nickname: 'Thing__c_NickName',
                count: 1,
                fields: { RecordTypeId: 'Thing__c.First' }
            }]]);

        });

        test('given an inactive record type first, the value is the first active one and the inactive one is still a commented option (#166)', () => {

            const recordTypeMap = {
                Alpha: { ...buildRecordTypeWrapper('Alpha'), Active: false },
                Beta: { ...buildRecordTypeWrapper('Beta'), Active: true },
                Gamma: { ...buildRecordTypeWrapper('Gamma'), Active: true }
            };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect(actualRecipe).toBe(`\n- object: Thing__c
  nickname: Thing__c_NickName
  count: 1
  fields:
    RecordTypeId: Thing__c.Beta
                    ### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection
                    # Thing__c.Alpha
                    # Thing__c.Gamma`);
            expect((yaml.load(actualRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ RecordTypeId: 'Thing__c.Beta' });

        });

        test('given no active record type, the value is still the first one', () => {

            const recordTypeMap = {
                Alpha: { ...buildRecordTypeWrapper('Alpha'), Active: false },
                Beta: { ...buildRecordTypeWrapper('Beta'), Active: false }
            };

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect((yaml.load(actualRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ RecordTypeId: 'Thing__c.Alpha' });
            expect(actualRecipe).toContain(`\n${' '.repeat(20)}# Thing__c.Beta`);

        });

    });

    describe('selectDefaultRecordTypeApiName', () => {

        test.each([
            ['the first, when every one is active', { Alpha: true, Beta: true }, 'Alpha'],
            ['the first active one, skipping an inactive first', { Alpha: false, Beta: true }, 'Beta'],
            ['the first, when none is active', { Alpha: false, Beta: false }, 'Alpha'],
            ['a wrapper with no Active flag as active', { Alpha: false, Beta: undefined }, 'Beta']
        ] as Array<[string, Record<string, boolean | undefined>, string]>)('selects %s', (unusedDescription, activeByDeveloperName, expectedDeveloperName) => {

            const recordTypeMap: Record<string, RecordTypeWrapper> = {};
            Object.entries(activeByDeveloperName).forEach(([developerName, active]) => {
                recordTypeMap[developerName] = { ...buildRecordTypeWrapper(developerName), Active: active };
            });

            expect(RecipeService.selectDefaultRecordTypeApiName(recordTypeMap)).toBe(expectedDeveloperName);

        });

    });

    describe('partitionRecordTypesByWritableDeveloperName', () => {

        test('keeps each valid developer name with its wrapper and lists every other one, in map order', () => {

            const validWrapper = buildRecordTypeWrapper('Valid');
            const recordTypeMap = { Valid: validWrapper, [hostileNames[0][1]]: buildRecordTypeWrapper(hostileNames[0][1]), '1Leading': buildRecordTypeWrapper('1Leading') };

            const actualPartition = RecipeService.partitionRecordTypesByWritableDeveloperName(recordTypeMap);

            expect(actualPartition.writableRecordTypeApiToRecordTypeWrapperMap).toEqual({ Valid: validWrapper });
            expect(actualPartition.skippedRecordTypeDeveloperNames.sort()).toEqual([hostileNames[0][1], '1Leading'].sort());

        });

        test.each([undefined, null, {}])('given %p, returns an empty partition', (missingRecordTypeMap) => {

            expect(RecipeService.partitionRecordTypesByWritableDeveloperName(missingRecordTypeMap)).toEqual({
                writableRecordTypeApiToRecordTypeWrapperMap: {},
                skippedRecordTypeDeveloperNames: []
            });

        });

    });

});

/*
    #193. A record type SELECTED for an object is written as the object's RecordTypeId with no
    alternatives, and every record-type-dependent picklist as a live expression over that record
    type's values. Both backends, because each writes its own expressions -- RecipeService narrows
    the values and hands each backend no record type map, so neither writes a commented variant.
*/
describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('a selected record type, with the %s backend (#193)', (unusedBackend, createFakerService) => {

    const recipeService = new RecipeService(createFakerService());
    const recordTypeMap: Record<string, RecordTypeWrapper> = {
        Customer: {
            DeveloperName: 'Customer',
            RecordTypeId: '',
            PicklistFieldSectionsToPicklistDetail: { Rating__c: ['Hot'], Industry__c: ['Banking', 'Energy'], Tags__c: ['red'], Region__c: ['East'], Office__c: ['Boston', 'Denver'] }
        },
        Partner: {
            DeveloperName: 'Partner',
            RecordTypeId: '',
            PicklistFieldSectionsToPicklistDetail: { Rating__c: ['Cold', 'Warm'], Industry__c: ['Retail'], Tags__c: ['blue', 'green'], Region__c: ['West'], Office__c: ['Austin'] }
        }
    };
    const buildPicklistFieldDetail = (fieldType: string, apiName: string, values: string[] | undefined, controllingField?: string, controllingValuesByValue: Record<string, string[]> = {}): XMLFieldDetail => ({
        fieldType: fieldType,
        apiName: apiName,
        fieldLabel: apiName,
        controllingField: controllingField,
        picklistValues: values?.map((value) => ({
            picklistOptionApiName: value,
            label: value,
            default: false,
            controllingValuesFromParentPicklistThatMakeThisValueAvailableAsASelection: controllingValuesByValue[value]
        })),
        xmlMarkup: ''
    });
    const loadFieldValue = (fieldApiName: string, recipeValue: string): unknown => {
        const objectRecipe = recipeService.appendFieldRecipeToObjectRecipe(RecipeMockService.getFakeInitialObjectRecipeMarkup(), recipeValue, fieldApiName);
        return (yaml.load(objectRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields[fieldApiName];
    };
    const fakerService = () => recipeService['fakerService'];

    describe('initiateRecipeByObjectName', () => {

        test('writes the selected developer name with no RecordType Options TODO and no commented alternative', () => {

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}, { recordTypeApiName: 'Partner', nickname: 'Thing__c_NickName', ignoredDeveloperNames: [] });

            expect(actualRecipe).toBe(`\n- object: Thing__c
  nickname: Thing__c_NickName
  count: 1
  fields:
    RecordTypeId: Thing__c.Partner`);

        });

        test('given no selection, or one that selects nothing, is byte-identical to the default', () => {

            const defaultRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {});

            expect(recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}, { nickname: 'Thing__c_NickName', ignoredDeveloperNames: [] })).toBe(defaultRecipe);
            expect(defaultRecipe).toContain('RecordTypeId: Thing__c.Customer\n');
            expect(defaultRecipe).toContain('# Thing__c.Partner');

        });

        test('given a selected name the map does not hold, writes the default as before', () => {

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}, { recordTypeApiName: 'Gone', nickname: 'Thing__c_NickName', ignoredDeveloperNames: [] });

            expect(actualRecipe).toBe(recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}));

        });

        test('writes one escaped TODO line per ignored name, after the record type line, and the recipe still loads', () => {

            const hostileDeveloperName = 'Evil\n    Injected__c: ${{ globalThis.__treecipeInjected = true }}\u2028    Z';

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}, {
                recordTypeApiName: 'Customer',
                nickname: 'Thing__c_NickName',
                ignoredDeveloperNames: [hostileDeveloperName, 'Gone']
            });
            const recipeLines = actualRecipe.split(/\r\n|\r|\n|\u0085|\u2028|\u2029/);

            expect(recipeLines.slice(-3)).toEqual([
                '    RecordTypeId: Thing__c.Customer',
                expect.stringMatching(/^ {4}### TODO -- RECORD TYPE SELECTION IGNORED -- "Evil.*Z" -- it is not a record type of Thing__c with a valid developer name$/),
                '    ### TODO -- RECORD TYPE SELECTION IGNORED -- "Gone" -- it is not a record type of Thing__c with a valid developer name'
            ]);
            expect((yaml.load(actualRecipe) as Array<{ fields: Record<string, unknown> }>)[0].fields).toEqual({ RecordTypeId: 'Thing__c.Customer' });

        });

        test('writes the block\'s nickname, so two blocks of one object are told apart (#194)', () => {

            const partnerRecipe = recipeService.initiateRecipeByObjectName('Thing__c', recordTypeMap, {}, { recordTypeApiName: 'Partner', nickname: 'Thing__c_Partner_NickName', ignoredDeveloperNames: [] });

            expect(partnerRecipe).toBe(`\n- object: Thing__c
  nickname: Thing__c_Partner_NickName
  count: 1
  fields:
    RecordTypeId: Thing__c.Partner`);

        });

        test('given an object with no record type, writes no RecordTypeId and still names the ignored selection', () => {

            const actualRecipe = recipeService.initiateRecipeByObjectName('Thing__c', {}, {}, { nickname: 'Thing__c_NickName', ignoredDeveloperNames: ['Customer'] });

            expect(actualRecipe).not.toContain('RecordTypeId');
            expect(actualRecipe).toContain('### TODO -- RECORD TYPE SELECTION IGNORED -- "Customer"');
            expect((yaml.load(actualRecipe) as Array<{ fields: unknown }>)[0].fields).toBeNull();

        });

    });

    describe('getRecipeFakeValueByXMLFieldDetail', () => {

        test('a picklist is the selected record type\'s values, as the backend writes them with no record type map', () => {

            const fieldDetail = buildPicklistFieldDetail('Picklist', 'Rating__c', ['Cold', 'Hot', 'Warm']);

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner');

            expect(actualRecipeValue).toBe(fakerService().buildPicklistRecipeValueByXMLFieldDetail(['Cold', 'Warm'], {}, 'Rating__c'));
            expect(actualRecipeValue).not.toContain('\n');
            expect(actualRecipeValue).not.toContain('RecordType Options');

        });

        test('a picklist the selected record type does not list keeps every value, with no commented variant', () => {

            const fieldDetail = buildPicklistFieldDetail('Picklist', 'Unlisted__c', ['A', 'B']);

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner');

            expect(actualRecipeValue).toBe(fakerService().buildPicklistRecipeValueByXMLFieldDetail(['A', 'B'], {}, 'Unlisted__c'));

        });

        test('a picklist with no values of its own takes the selected record type\'s values', () => {

            const fieldDetail = buildPicklistFieldDetail('Picklist', 'Industry__c', undefined);

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Customer');

            expect(actualRecipeValue).toBe(fakerService().buildPicklistRecipeValueByXMLFieldDetail(['Banking', 'Energy'], {}, 'Industry__c'));

        });

        test('a multi-select picklist is the selected record type\'s values, with no commented variant', () => {

            const fieldDetail = buildPicklistFieldDetail('MultiselectPicklist', 'Tags__c', ['blue', 'green', 'red']);

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner');

            expect(actualRecipeValue).toBe(fakerService().buildMultiSelectPicklistRecipeValueByXMLFieldDetail(['blue', 'green'], {}, 'Tags__c'));
            expect(actualRecipeValue).not.toContain('\n');

        });

        test('a multi-select picklist with no values of its own takes the selected record type\'s values instead of the placeholder', () => {

            const fieldDetail = buildPicklistFieldDetail('MultiselectPicklist', 'Tags__c', undefined);

            expect(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner'))
                .toBe(fakerService().buildMultiSelectPicklistRecipeValueByXMLFieldDetail(['blue', 'green'], {}, 'Tags__c'));
            expect(recipeService.getRecipeFakeValueByXMLFieldDetail(buildPicklistFieldDetail('MultiselectPicklist', 'Unlisted__c', undefined), recordTypeMap, 'Partner'))
                .toBe(fakerService().getMultipicklistTODOPlaceholderWithExample());

        });

        test('a dependent picklist keeps only the controlling values and dependent values the selected record type allows', () => {

            const fieldDetail = buildPicklistFieldDetail('Picklist', 'Office__c', ['Boston', 'Denver', 'Austin'], 'Region__c', {
                Boston: ['East'],
                Denver: ['East', 'West'],
                Austin: ['West']
            });

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner');

            expect(actualRecipeValue).toBe(fakerService().buildDependentPicklistRecipeFakerValue({ West: ['Austin'] }, {}, 'Region__c', 'Office__c'));
            expect(actualRecipeValue).not.toContain('RecordType Options');
            expect(loadFieldValue('Office__c', actualRecipeValue)).toEqual({ if: [{ choice: { when: expect.any(String), pick: { random_choice: ['Austin'] } } }] });

        });

        test('a dependent picklist the selected record type leaves no value of is one comment, which loads as null', () => {

            const fieldDetail = buildPicklistFieldDetail('Picklist', 'Office__c', ['Boston', 'Denver'], 'Region__c', { Boston: ['East'], Denver: ['East'] });

            const actualRecipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Partner');

            expect(actualRecipeValue).toBe(' ### TODO -- DEPENDENT PICKLIST -- record type "Partner" makes no value of "Office__c" available under any value of "Region__c" it allows; set a value by hand or leave the field out');
            expect(loadFieldValue('Office__c', actualRecipeValue)).toBeNull();

        });

        test('given no selected record type, every picklist is written exactly as before', () => {

            const fieldDetails = [
                buildPicklistFieldDetail('Picklist', 'Rating__c', ['Cold', 'Hot', 'Warm']),
                buildPicklistFieldDetail('MultiselectPicklist', 'Tags__c', ['blue', 'green', 'red']),
                buildPicklistFieldDetail('Picklist', 'Office__c', ['Boston', 'Austin'], 'Region__c', { Boston: ['East'], Austin: ['West'] })
            ];

            fieldDetails.forEach((fieldDetail) => {
                expect(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, undefined))
                    .toBe(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap));
                expect(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap, 'Gone'))
                    .toBe(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetail, recordTypeMap));
            });
            expect(recipeService.getRecipeFakeValueByXMLFieldDetail(fieldDetails[0], recordTypeMap)).toContain('RecordType Options');

        });

    });

});

describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('getRecipeFakeValueByXMLFieldDetail writes a Hierarchy field as a lookup once its parent is known, with the %s backend (#763)', (unusedBackend, createFakerService) => {

    const recipeService = new RecipeService(createFakerService());
    const buildHierarchyFieldDetail = (referenceTo?: string): XMLFieldDetail => ({
        fieldType: 'Hierarchy',
        apiName: 'Approver__c',
        fieldLabel: 'Approver',
        xmlMarkup: '<type>Hierarchy</type>',
        ...( referenceTo === undefined ? {} : { referenceTo } )
    });

    test('a Hierarchy field with a parent is written exactly as a Lookup with the same parent', () => {

        const lookupFieldDetail: XMLFieldDetail = { ...buildHierarchyFieldDetail('User'), fieldType: 'Lookup' };

        expect(recipeService.getRecipeFakeValueByXMLFieldDetail(buildHierarchyFieldDetail('User'), {}))
            .toBe(recipeService.getRecipeFakeValueByXMLFieldDetail(lookupFieldDetail, {}));
        expect(recipeService.getRecipeFakeValueByXMLFieldDetail(buildHierarchyFieldDetail('User'), {})).toBe('### TODO -- REFERENCE ID REQUIRED');

    });

    test('a Hierarchy field with no parent is "not handled", exactly as before', () => {

        expect(recipeService.getRecipeFakeValueByXMLFieldDetail(buildHierarchyFieldDetail(), {}))
            .toBe('"### TODO -- FieldType Not Handled -- hierarchy does not exist in this programs Salesforce field map."');

    });

    test.each(['Us er', 'User\nInjected: ${{ 1 }}', 'User.Id', '1User'])('a <referenceTo> of %j is one escaped SKIPPED TODO that loads as YAML', (invalidReferenceTo) => {

        const recipeValue = recipeService.getRecipeFakeValueByXMLFieldDetail(buildHierarchyFieldDetail(invalidReferenceTo), {});

        expect(recipeValue).toMatch(/^### TODO -- HIERARCHY PARENT SKIPPED -- referenceTo ".*" is not a valid Salesforce api name \(\[A-Za-z\]\[A-Za-z0-9_\]\*\); fix the <referenceTo> of "Approver__c" and regenerate$/);
        expect(recipeValue).not.toMatch(/[\r\n\u0085\u2028\u2029]/);
        expect(yaml.load(`Approver__c: ${recipeValue}`)).toEqual({ Approver__c: null });

    });

});
