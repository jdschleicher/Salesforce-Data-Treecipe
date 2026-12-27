import { RecordTypeWrapper } from "../../ObjectInfoWrapper/RecordTypesWrapper";
import { IRecipeFakerService } from "../IRecipeFakerService";
import { RecipeYamlScalar } from "../../RecipeYamlScalar/RecipeYamlScalar";
import { RecipeFieldConstraint, RecipeFieldConstraintDateBound, ResolvedRecipeFieldConstraint } from "../../RecipeFieldConstraint/RecipeFieldConstraint";
import { IValidationRuleRegexAtom } from "../../ValidationRuleAnalyzerService/ValidationRuleAnalyzerService";

export class FakerJSRecipeFakerService implements IRecipeFakerService {

    openingRecipeSyntax:string = `\${{`;
    closingRecipeSyntax:string = `}}`;

    generateTabs(tabCount: number):string {
        const spacesPerTab = 4;
        return ' '.repeat(spacesPerTab * tabCount);
    }

    buildDependentPicklistRecipeFakerValue(controllingValueToPicklistOptions: Record<string, string[]>, 
                                            recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
                                            controllingField: string,
                                            fieldApiName: string
                                        ): string {
    
        let allDependentPicklistChoiceRecipe:string;

        const newLineBreak = `\n`;
        
        for ( const controllingValueKey in controllingValueToPicklistOptions ) {

            let randomChoicesBreakdown:string;

            let picklistValuesAvailableForChoice = controllingValueToPicklistOptions[controllingValueKey];
            // get initial list of all available picklist values before record type sections
            picklistValuesAvailableForChoice.forEach( value => {

                const choiceItem = FakerJSRecipeFakerService.buildDependentPicklistChoiceItem(value);
                if (randomChoicesBreakdown) {
                    randomChoicesBreakdown += `${newLineBreak}${this.generateTabs(5)}- ${choiceItem}`;
                } else {
                    randomChoicesBreakdown = `- ${choiceItem}`;
                }

            });   

            const allRecordTypeChoicesBreakdown = this.updateDependentPicklistRecipeFakerValueByRecordTypeSections( 
                                                        recordTypeApiToRecordTypeWrapperMap, 
                                                        fieldApiName, 
                                                        controllingField,
                                                        controllingValueKey
                                                    );

            if (allRecordTypeChoicesBreakdown) {
                randomChoicesBreakdown += allRecordTypeChoicesBreakdown;
            }

            let dependentPicklistRandomChoiceRecipe = 
`${this.generateTabs(2)}- choice:
${this.generateTabs(3)}when: ${this.openingRecipeSyntax} ${controllingField} == '${FakerJSRecipeFakerService.escapePicklistValueForJavaScriptString(controllingValueKey, "'")}' ${this.closingRecipeSyntax}
${this.generateTabs(3)}pick:
${this.generateTabs(4)}random_choice:
${this.generateTabs(5)}${randomChoicesBreakdown}`;

            if (!(allDependentPicklistChoiceRecipe)) {
                allDependentPicklistChoiceRecipe = dependentPicklistRandomChoiceRecipe;
            } else {
                const lineBreakRandomChoiceRecipe = `\n${dependentPicklistRandomChoiceRecipe}`;
                allDependentPicklistChoiceRecipe += lineBreakRandomChoiceRecipe;
            }

        }

        let fakeDependentPicklistRecipeValue = "";

        if (fakeDependentPicklistRecipeValue) {
            fakeDependentPicklistRecipeValue += `\n${this.generateTabs(2)}${allDependentPicklistChoiceRecipe}`;
        } else {
            fakeDependentPicklistRecipeValue = `\n${this.generateTabs(1.5)}if:`;
            fakeDependentPicklistRecipeValue += `\n${allDependentPicklistChoiceRecipe}`;
        }

        return fakeDependentPicklistRecipeValue;

    }

    updateDependentPicklistRecipeFakerValueByRecordTypeSections(recordTypeNameByRecordTypeWrapper: Record<string, RecordTypeWrapper>,
        dependentFieldApiName: string,
        controllingFieldApiName: string,
        controllingValue: string
    ): string {

        const newLineBreak: string = `\n`;
        let allRecordTypeChoicesBreakdown:string = '';    

        Object.entries(recordTypeNameByRecordTypeWrapper).forEach(([recordTypeApiNameKey, recordTypeWrapper]) => {

            const availableRecordTypePicklistValuesForControllingField = recordTypeWrapper.PicklistFieldSectionsToPicklistDetail[controllingFieldApiName];

            const noPicklistValuesForRecordTypeVerbiage = `${newLineBreak}${this.generateTabs(5)}### TODO: -- RecordType Options -- ${recordTypeApiNameKey} -- "${RecipeYamlScalar.escapeForComment(controllingValue)}" is not an available value for ${controllingFieldApiName} for record type ${recordTypeApiNameKey}`;

            if ( !availableRecordTypePicklistValuesForControllingField || !availableRecordTypePicklistValuesForControllingField.includes(controllingValue) ) {

                /*
                EITHER
                - picklist value not available for record type so no dependent picklist values to process
                - controlling api field doesn't exist in record type markup so no dependent picklist values to process
                */
                allRecordTypeChoicesBreakdown += noPicklistValuesForRecordTypeVerbiage;

            } else {

                let recordTypeChoicesBreakdown:string;

                const picklistValuesForDependentField = recordTypeWrapper.PicklistFieldSectionsToPicklistDetail[dependentFieldApiName];

                /*
                    A record type can expose the CONTROLLING field, with this controlling value
                    available, and still not include the dependent field in its picklist sections at
                    all. That is a gap in one record type, not a reason to abort the whole run --
                    without this guard the undefined lookup threw and took recipe generation down for
                    every remaining field.
                */
                if ( !picklistValuesForDependentField ) {

                    allRecordTypeChoicesBreakdown += `${newLineBreak}${this.generateTabs(5)}### TODO: -- RecordType Options -- ${recordTypeApiNameKey} -- ${dependentFieldApiName} is not an available field for record type ${recordTypeApiNameKey}`;
                    return;

                }

                picklistValuesForDependentField.forEach( recordTypeAvailablePicklistValue => {

                    const choiceItem = FakerJSRecipeFakerService.buildDependentPicklistChoiceItem(recordTypeAvailablePicklistValue);
                    if (recordTypeChoicesBreakdown) {
                        recordTypeChoicesBreakdown += `${newLineBreak}${this.generateTabs(5)}- ${choiceItem}`;
                    } else {
                        const recordTypeTodoVerbiage = `### TODO: -- RecordType Options -- ${recordTypeApiNameKey} -- SELECT THIS SECTION OF OPTIONS IF USING RECORD TYPE -- ${recordTypeApiNameKey}`;
                        recordTypeChoicesBreakdown = `${newLineBreak}${this.generateTabs(5)}${recordTypeTodoVerbiage}${newLineBreak}${this.generateTabs(5)}- ${choiceItem}`;                                
                    }

                });

                allRecordTypeChoicesBreakdown += recordTypeChoicesBreakdown;
            }

        });

        return allRecordTypeChoicesBreakdown;

    }

    buildPicklistRecipeValueByXMLFieldDetail(availablePicklistChoices: string[],
                                                recordTypeNameByRecordTypeWrapper: Record<string, RecordTypeWrapper>,
                                                fieldApiName: string): string {

        let fakeRecipeValue = '';

        if ( !(availablePicklistChoices) || availablePicklistChoices.length === 0 ) {
            // indicates no svs or picklistvlaues
            return "### TODO: This picklist field needs manually updated with either a standard value set list or global value set";

        } 
         
        const fakerJoinedChoicesSyntax = this.buildPicklistFakerArraySingleElementSyntaxByPicklistOptions(availablePicklistChoices);
        fakeRecipeValue = `${this.openingRecipeSyntax} ${fakerJoinedChoicesSyntax} ${this.closingRecipeSyntax}`;

        const recordTypeBasedRecipeValues = this.buildRecordTypeBasedPicklistRecipeValue(recordTypeNameByRecordTypeWrapper, fieldApiName);
        if ( recordTypeBasedRecipeValues) {
            fakeRecipeValue += `\n${recordTypeBasedRecipeValues}`;
        }

        return fakeRecipeValue;

    }

    buildRecordTypeBasedPicklistRecipeValue(recordTypeNameByRecordTypeWrapper: Record<string, RecordTypeWrapper>,
                                                associatedFieldApiName: string) {

        let allRecordTypeBasedPicklistOptions:string = '';
        const newLineBreak = `\n`;

        Object.entries(recordTypeNameByRecordTypeWrapper).forEach(([recordTypeApiNameKey, recordTypeWrapper]) => {

            const availableRecordTypePicklistValuesForField = recordTypeWrapper.PicklistFieldSectionsToPicklistDetail[associatedFieldApiName];
            if ( availableRecordTypePicklistValuesForField ) {

                const fakerJoinedChoicesSyntax = this.buildPicklistFakerArraySingleElementSyntaxByPicklistOptions(availableRecordTypePicklistValuesForField);
                const recordTypBasedFakeRecipeValue = `${this.openingRecipeSyntax} ${fakerJoinedChoicesSyntax} ${this.closingRecipeSyntax}`;

                let recordTypeTodoVerbiage = `${this.generateTabs(5)}### TODO: -- RecordType Options -- ${recordTypeApiNameKey} -- Below is the faker recipe for the record type ${recordTypeApiNameKey} for the field ${associatedFieldApiName}`;
                // COMMENTED OUT: A BARE EXPRESSION INDENTED UNDER THE FIELD'S VALUE IS NOT YAML, AND BOTH PARSERS REJECT THE WHOLE FILE
                recordTypeTodoVerbiage += `${newLineBreak}${this.generateTabs(5)}# ${recordTypBasedFakeRecipeValue}`;

                if ( allRecordTypeBasedPicklistOptions.trim() === '' ) {
                    // check to see if allRecordTypeBasedPicklistOptions has been given an initial value to properly handle recipe spacing
                    allRecordTypeBasedPicklistOptions = `${recordTypeTodoVerbiage}`;
                } else {
                    allRecordTypeBasedPicklistOptions += `${newLineBreak}${recordTypeTodoVerbiage}`;
                }

            }

        });

        return allRecordTypeBasedPicklistOptions;

    }


    buildMultiSelectPicklistRecipeValueByXMLFieldDetail(availablePicklistChoices: string[],
                                                            recordTypeNameByRecordTypeWrapper: Record<string, RecordTypeWrapper>,
                                                            associatedFieldApiName
                                                        ): string {
   
        const fakerJoinedChoicesSyntax = this.buildMultPicklistFakerArrayElementsSyntaxByPicklistOptions(availablePicklistChoices);
        let fakeMultiSelectRecipeValue = `${this.openingRecipeSyntax} ${fakerJoinedChoicesSyntax} ${this.closingRecipeSyntax}`;

        const recordTypeBasedRecipeValues = this.buildRecordTypeBasedMultipicklistRecipeValue(recordTypeNameByRecordTypeWrapper, associatedFieldApiName);
        if ( recordTypeBasedRecipeValues) {
            fakeMultiSelectRecipeValue += `\n${recordTypeBasedRecipeValues}`;
        }
        return fakeMultiSelectRecipeValue;

    }

    buildRecordTypeBasedMultipicklistRecipeValue(recordTypeNameByRecordTypeWrapper: Record<string, RecordTypeWrapper>,
                                                    associatedFieldApiName: string) {

        let allRecordTypeBasedMultiselectPicklistOptions:string = '';
        const newLineBreak = `\n`;

        Object.entries(recordTypeNameByRecordTypeWrapper).forEach(([recordTypeApiNameKey, recordTypeWrapper]) => {

            const availableRecordTypePicklistValuesForField = recordTypeWrapper.PicklistFieldSectionsToPicklistDetail[associatedFieldApiName];
            if ( availableRecordTypePicklistValuesForField ) {

                const fakerJSJoinedMultiPicklsitChoicesSyntax = this.buildMultPicklistFakerArrayElementsSyntaxByPicklistOptions(availableRecordTypePicklistValuesForField);
                const recordTypBasedFakeRecipeValue = `${this.openingRecipeSyntax} ${fakerJSJoinedMultiPicklsitChoicesSyntax} ${this.closingRecipeSyntax}`;
                let recordTypeTodoVerbiage = `${this.generateTabs(5)}### TODO: -- RecordType Options -- ${recordTypeApiNameKey} -- Below is the Multiselect faker recipe for the record type ${recordTypeApiNameKey} for the field ${associatedFieldApiName}`;
                // COMMENTED OUT: A BARE EXPRESSION INDENTED UNDER THE FIELD'S VALUE IS NOT YAML, AND BOTH PARSERS REJECT THE WHOLE FILE
                recordTypeTodoVerbiage += `${newLineBreak}${this.generateTabs(5)}# ${recordTypBasedFakeRecipeValue}`;

                if ( allRecordTypeBasedMultiselectPicklistOptions.trim() === '' ) {
                    // check to see if allRecordTypeBasedPicklistOptions has been given an initial value to properly handle recipe spacing
                    allRecordTypeBasedMultiselectPicklistOptions = `${recordTypeTodoVerbiage}`;
                } else {
                    allRecordTypeBasedMultiselectPicklistOptions += `${newLineBreak}${recordTypeTodoVerbiage}`;
                }

            }

        });

        return allRecordTypeBasedMultiselectPicklistOptions;

    }

    /*
        A picklist value is UNTRUSTED text -- it comes from field metadata or a global value set in
        whatever repository the user opened. EVERY site that writes one into an expression goes
        through here: the arrayElement(s) lists (in backticks, which FakerJSRecipeProcessor hands to
        new Function()) and a dependent picklist's when: condition (in single quotes, which the
        processor parses and unescapes itself).

        Escaped, in this order:
          \   first, or the escapes added below would themselves be re-escaped
          the enclosing quote, which would end the string
          ${  opens an interpolation in a template literal, evaluating anything without a backtick
          }   the processor finds an expression's end at the first }}, wherever it is
          ": " and " #", which end a plain YAML scalar or begin a comment on the same line
          line breaks and other non-printables, as either YAML parser sees them (RecipeYamlScalar)

        Escaping, not stripping: the string evaluates (or unescapes) to exactly the value, and a value
        with none of these characters is written unchanged.
    */
    static escapePicklistValueForJavaScriptString(picklistValue: string, enclosingQuote: '`' | "'"): string {

        const escapedPicklistValue = String(picklistValue)
            .replace(/\\/g, '\\\\')
            .split(enclosingQuote).join(`\\${enclosingQuote}`)
            .replace(/\$\{/g, '\\${')
            .replace(/\}/g, '\\}')
            .replace(/: /g, ':\\x20')
            .replace(/ #/g, '\\x20#');

        return RecipeYamlScalar.escapeNonPrintableCharacters(escapedPicklistValue);

    }

    /*
        A dependent picklist's choices are YAML list items, not expressions: the processor picks one
        and writes it as it loaded. So only the YAML has to hold, and an ordinary value stays plain.
    */
    static buildDependentPicklistChoiceItem(picklistValue: string): string {

        const value = String(picklistValue);
        return RecipeYamlScalar.isSafeAsPlainScalar(value) ? value : RecipeYamlScalar.toDoubleQuotedScalar(value);

    }

    buildPicklistFakerArraySingleElementSyntaxByPicklistOptions(availablePicklistChoices: string[] ):string {

        const joinedChoices = availablePicklistChoices
            .map(option => `\`${FakerJSRecipeFakerService.escapePicklistValueForJavaScriptString(option, '`')}\``)
            .join(',');
        const fakerjsChoicesSyntax = `faker.helpers.arrayElement([${joinedChoices}])`;

        return fakerjsChoicesSyntax;

    }

    buildMultPicklistFakerArrayElementsSyntaxByPicklistOptions(availablePicklistChoices: string[] ):string {

        const joinedChoices = availablePicklistChoices
            .map(option => `\`${FakerJSRecipeFakerService.escapePicklistValueForJavaScriptString(option, '`')}\``)
            .join(',');
        const fakerjsChoicesSyntax = `(faker.helpers.arrayElements([${joinedChoices}])).join(';')`;

        return fakerjsChoicesSyntax;

    }

    buildPicklistChoiceExpression(picklistValues: string[], isMultiSelect: boolean): string {

        const choicesSyntax = isMultiSelect
            ? this.buildMultPicklistFakerArrayElementsSyntaxByPicklistOptions(picklistValues)
            : this.buildPicklistFakerArraySingleElementSyntaxByPicklistOptions(picklistValues);

        return `${this.openingRecipeSyntax} ${choicesSyntax} ${this.closingRecipeSyntax}`;

    }

    getMapSalesforceFieldToFakerValue():Record<string, string> {

        const salesforceFieldToNPMFakerMap: Record<string, string> = {
            'text': `\${{ faker.lorem.text(5).substring(0, 255) }}`,
            'textarea': `\${{ faker.lorem.paragraph() }}`,
            'longtextarea': `\${{ faker.lorem.text(100) }}`,
            'html': `\${{ faker.string.alpha(10) }}`,
            'email': `\${{ faker.internet.email() }}`,
            'phone': `|
                \${{ faker.phone.number({style:'national'}) }}`,
            'url': `\${{ faker.internet.url() }}`,
            'number': `|
                \${{ faker.number.int({min: 0, max: 999999}) }}`,
            'currency': `\${{ faker.finance.amount(0, 999999, 2) }}`,
            'percent': `|
                \${{ faker.number.float({ min: 0, max: 99, precision: 0.01 }).toFixed(2) }}`,
            'date': `|
                \${{ faker.date.between({ from: new Date('2023-01-01'), to: new Date() }).toISOString().split('T')[0] }}`,
            'datetime': `|
                \${{ faker.date.between({ from: new Date('2023-01-01T00:00:00Z'), to: new Date() }).toISOString() }}`,
            'time': `|
                \${{ faker.date.between({ from: new Date('1970-01-01T00:00:00Z'), to: new Date('1970-01-01T23:59:59Z') }).toISOString().split('T')[1] }}`,
            'checkbox': `\${{ faker.datatype.boolean() }}`,
            'picklist': 'GENERATED BY FIELD XML MARKUP',
            'multiselectpicklist': 'GENERATED BY FIELD XML MARKUP',
            'lookup': '### TODO -- REFERENCE ID REQUIRED',
            'masterdetail': '### TODO -- REFERENCE ID REQUIRED',
            'hierarchy': '### TODO -- REFERENCE ID REQUIRED'
        };

        return salesforceFieldToNPMFakerMap;
    }

    /*
        Keyed by address component, NOT by component api name -- the compound field's api name decides
        whether a component is "BillingStreet" or "Site_Address__Street__s", and that derivation is
        Salesforce metadata knowledge that RecipeService owns rather than a faker concern.
    */
    getAddressComponentToRecipeValueMap(): Record<string, string> {

        const addressComponentToFakerValue: Record<string, string> = {
            'Street': `\${{faker.location.streetAddress()}}`,
            'City': `\${{faker.location.city()}}`,
            'State': `\${{faker.location.state()}}`,
            'PostalCode': `\${{faker.location.zipCode()}}`,
            'Country': `\${{faker.location.country()}}`
        };

        return addressComponentToFakerValue;

    }

    /*
        Bounds are stated explicitly rather than left to the faker defaults so the recipe itself
        carries the valid coordinate range a reader (or a test) can check, instead of it being a
        property of whichever faker version happens to be installed.

        Stating them costs a "|" block scalar, and that is not cosmetic. A recipe value is a YAML
        SCALAR, and a plain one may not contain ": " -- js-yaml rejects the document, and
        FakerJSRecipeProcessor calls yaml.load() over the WHOLE recipe file, so one bad value takes
        every other field on every other object down with it rather than just its own line. Every
        expression in this service carrying a colon-space is emitted this way for that reason:
        'number', 'percent', 'date', 'datetime', 'time', and the precision/scale builders.
    */
    getGeolocationComponentToRecipeValueMap(): Record<string, string> {

        const geolocationComponentToFakerValue: Record<string, string> = {
            'Latitude': `|
                \${{faker.location.latitude({ min: -90, max: 90 })}}`,
            'Longitude': `|
                \${{faker.location.longitude({ min: -180, max: 180 })}}`
        };

        return geolocationComponentToFakerValue;

    }

    // THE SAME VALUES THE Contact STANDARD FIELD MAP WRITES, SO A PERSON'S NAME READS ALIKE ON EVERY OBJECT (#114)
    getNameComponentToRecipeValueMap(): Record<string, string> {

        const nameComponentToFakerValue: Record<string, string> = {
            'Salutation': `\${{faker.helpers.arrayElement(['Mr.', 'Ms.', 'Mrs.', 'Dr.'])}}`,
            'FirstName': `\${{faker.person.firstName()}}`,
            'LastName': `\${{faker.person.lastName()}}`
        };

        return nameComponentToFakerValue;

    }

    /*
        The fields a standard parent object needs to be inserted, and nothing else: what the Recipe
        Cockpit writes when it adds a lookup's parent to a recipe (#294). Each value is this backend's
        own standard-object value, so the block reads like one Generate Treecipe wrote. An object with
        no required field (Case) has an empty entry and is written with its count only.
    */
    getMinimumRequiredFieldsTemplate(): Record<string, Record<string, string>> {

        const minimumRequiredFieldApiNamesByObject: Record<string, string[]> = {
            "Account": [ "Name" ],
            "Contact": [ "LastName" ],
            "Lead": [ "LastName", "Company" ],
            "Opportunity": [ "Name", "StageName", "CloseDate" ],
            "Case": []
        };

        const standardObjectValues = this.getOOTBObjectApiNameToFieldApiNameMap();

        return Object.fromEntries(Object.entries(minimumRequiredFieldApiNamesByObject).map(([objectApiName, fieldApiNames]) => [
            objectApiName,
            Object.fromEntries(fieldApiNames.map(fieldApiName => [fieldApiName, standardObjectValues[objectApiName][fieldApiName]]))
        ]));

    }

    getOOTBObjectApiNameToFieldApiNameMap(): Record<string, Record<string, string>> {

        const salesforceFakerMappings: Record<string, Record<string, string>> = {
            
            "Account": {
                "Name": `\${{faker.company.name()}}`,
                "AccountNumber": `\${{faker.string.numeric(8)}}`,
                "AnnualRevenue": `\${{faker.string.numeric(7)}}`,
                "BillingStreet": `\${{faker.location.streetAddress()}}`,
                "BillingCity": `\${{faker.location.city()}}`,
                "BillingState": `\${{faker.location.state()}}`,
                "BillingPostalCode": `\${{faker.location.zipCode()}}`,
                "BillingCountry": `\${{faker.location.country()}}`,
                "Description": `\${{faker.company.catchPhrase()}}`,
                "Industry": `\${{faker.helpers.arrayElement(['Technology', 'Finance', 'Healthcare', 'Retail', 'Manufacturing', 'Education'])}}`,
                "NumberOfEmployees": `\${{faker.string.numeric(4)}}`,
                "Phone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "Rating": `\${{faker.helpers.arrayElement(['Hot', 'Warm', 'Cold'])}}`,
                "ShippingStreet": `\${{faker.location.streetAddress()}}`,
                "ShippingCity": `\${{faker.location.city()}}`,
                "ShippingState": `\${{faker.location.state()}}`,
                "ShippingPostalCode": `\${{faker.location.zipCode()}}`,
                "ShippingCountry": `\${{faker.location.country()}}`,
                "Sic": `\${{faker.string.numeric(4)}}`,
                "Type": `\${{faker.helpers.arrayElement(['Customer', 'Partner', 'Prospect'])}}`,
                "Website": `\${{faker.internet.domainName()}}`
            },
                
            "Contact": {
                "FirstName": `\${{faker.person.firstName()}}`,
                "LastName": `\${{faker.person.lastName()}}`,
                "Email": `\${{faker.internet.email()}}`,
                "Phone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "MobilePhone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "Title": `\${{faker.job}}`,
                "Department": `\${{faker.helpers.arrayElement(['Sales', 'Marketing', 'IT', 'Finance', 'HR', 'Operations'])}}`,
                // THE AGE RANGE IS faker's DEFAULT, STATED: THE PROCESSOR READS "birthdate().toISOString()" AS ITS OWN date(...) SHORTHAND
                "Birthdate": `|
                    \${{faker.date.birthdate({ mode: 'age', min: 18, max: 80 }).toISOString().split('T')[0]}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "MailingStreet": `\${{faker.location.streetAddress()}}`,
                "MailingCity": `\${{faker.location.city()}}`,
                "MailingState": `\${{faker.location.state()}}`,
                "MailingPostalCode": `\${{faker.location.zipCode()}}`,
                "MailingCountry": `\${{faker.location.country()}}`,
                "OtherStreet": `\${{faker.location.streetAddress()}}`,
                "OtherCity": `\${{faker.location.city()}}`,
                "OtherState": `\${{faker.location.state()}}`,
                "OtherPostalCode": `\${{faker.location.zipCode()}}`,
                "OtherCountry": `\${{faker.location.country()}}`,
                "LeadSource": `\${{faker.helpers.arrayElement(['Web', 'Phone Inquiry', 'Partner', 'Purchased List', 'Other'])}}`,
                "Salutation": `\${{faker.helpers.arrayElement(['Mr.', 'Ms.', 'Mrs.', 'Dr.'])}}`,
                "AssistantName": `\${{faker.person.fullName()}}`,
                "AssistantPhone": `|
                    \${{faker.phone.number({style:'national'})}}`
            },
                
            "Opportunity": {
                "Name": `\${{faker.company.catchPhrase()}}`,
                "Amount": `|
                    \${{ faker.finance.amount({min: 0, max: 999999, dec: 2}) }}`,
                "CloseDate": `|
                    \${{ faker.date.between({from: (new Date().setDate(new Date().getDate() - 30)), to: (new Date().setDate(new Date().getDate() + 90)) }).toISOString().split('T')[0] }}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "LeadSource": `\${{faker.helpers.arrayElement(['Web', 'Phone Inquiry', 'Partner', 'Purchased List', 'Other'])}}`,
                "NextStep": `\${{faker.lorem.sentence()}}`,
                "Probability": `|
                    \${{ faker.finance.amount({min: 0, max: 99, dec: 1}) }}`,
                "StageName": `\${{faker.helpers.arrayElement(['Prospecting', 'Qualification', 'Needs Analysis', 'Value Proposition', 'Id. Decision Makers', 'Perception Analysis', 'Proposal/Price Quote', 'Negotiation/Review', 'Closed Won', 'Closed Lost'])}}`,
                "Type": `\${{faker.helpers.arrayElement(['New Customer', 'Existing Customer - Upgrade', 'Existing Customer - Replacement', 'Existing Customer - Downgrade'])}}`
            },
                
            "Lead": {
                "FirstName": `\${{faker.person.firstName()}}`,
                "LastName": `\${{faker.person.lastName()}}`,
                "Company": `\${{faker.company.name()}}`,
                "Title": `\${{faker.job}}`,
                "Email": `\${{faker.internet.email()}}`,
                "Phone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "MobilePhone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "Street": `\${{faker.location.streetAddress()}}`,
                "City": `\${{faker.location.city()}}`,
                "State": `\${{faker.location.state()}}`,
                "PostalCode": `\${{faker.location.zipCode()}}`,
                "Country": `\${{faker.location.country()}}`,
                "Industry": `\${{faker.helpers.arrayElement(['Technology', 'Finance', 'Healthcare', 'Retail', 'Manufacturing', 'Education'])}}`,
                "AnnualRevenue": `\${{faker.string.numeric(7)}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "LeadSource": `\${{faker.helpers.arrayElement(['Web', 'Phone Inquiry', 'Partner', 'Purchased List', 'Other'])}}`,
                "Rating": `\${{faker.helpers.arrayElement(['Hot', 'Warm', 'Cold'])}}`,
                "Status": `\${{faker.helpers.arrayElement(['Open - Not Contacted', 'Working - Contacted', 'Closed - Converted', 'Closed - Not Converted'])}}`,
                "NumberOfEmployees": `\${{faker.string.numeric(4)}}`
            },
                
            "Case": {
                "Subject": `\${{faker.company.catchPhrase()}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "Status": `\${{faker.helpers.arrayElement(['New', 'Working', 'Escalated', 'Closed'])}}`,
                "Origin": `\${{faker.helpers.arrayElement(['Email', 'Phone', 'Web', 'Social'])}}`,
                "Priority": `\${{faker.helpers.arrayElement(['High', 'Medium', 'Low'])}}`,
                "Type": `\${{faker.helpers.arrayElement(['Problem', 'Feature Request', 'Question'])}}`,
                "Reason": `\${{faker.helpers.arrayElement(['Installation', 'Equipment Complexity', 'Performance', 'Breakdown', 'Equipment Design', 'Feedback'])}}`,
                "SuppliedName": `\${{faker.person.fullName()}}`,
                "SuppliedEmail": `\${{faker.internet.email()}}`,
                "SuppliedPhone": `|
                    \${{faker.phone.number({style:'national'})}}`,
                "SuppliedCompany": `\${{faker.company.name()}}`
            },
                
            "Campaign": {
                "Name": `\${{faker.company.catchPhrase()}}`,
                "Type": `\${{faker.helpers.arrayElement(['Email', 'Webinar', 'Conference', 'Direct Mail', 'Advertisement'])}}`,
                "Status": `\${{faker.helpers.arrayElement(['Planned', 'In Progress', 'Completed', 'Aborted'])}}`,
                "StartDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 30)), to: (new Date().setDate(new Date().getDate() + 90)) }).toISOString().split('T')[0]}}`,
                "EndDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() + 91)), to: (new Date().setDate(new Date().getDate() + 180)) }).toISOString().split('T')[0]}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "BudgetedCost": `|
                    \${{ faker.finance.amount({min: 0, max: 99999, dec: 2}) }}`,
                "ActualCost": `|
                    \${{ faker.finance.amount({min: 0, max: 99999, dec: 2}) }}`,
                "ExpectedRevenue": `|
                    \${{ faker.finance.amount({min: 0, max: 999999, dec: 2}) }}`,
                "ExpectedResponse": `|
                    \${{ faker.finance.amount({min: 0, max: 99, dec: 1}) }}`
            },
                
            "Task": {
                "Subject": `\${{faker.company.catchPhrase()}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "Status": `\${{faker.helpers.arrayElement(['Not Started', 'In Progress', 'Completed', 'Waiting on someone else', 'Deferred'])}}`,
                "Priority": `\${{faker.helpers.arrayElement(['High', 'Normal', 'Low'])}}`,
                "ActivityDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 7)), to: (new Date().setDate(new Date().getDate() + 30)) }).toISOString().split('T')[0]}}`,
                "Type": `\${{faker.helpers.arrayElement(['Call', 'Meeting', 'Other'])}}`,
                "CallType": `\${{faker.helpers.arrayElement(['Inbound', 'Outbound'])}}`
            },
                
            "Event": {
                "Subject": `\${{faker.company.catchPhrase()}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "StartDateTime": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 7)), to: (new Date().setDate(new Date().getDate() + 30)) }).toISOString()}}`,
                "EndDateTime": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() + 31)), to: (new Date().setDate(new Date().getDate() + 38)) }).toISOString()}}`,
                "Location": `\${{faker.location.streetAddress()}}, \${{faker.location.city()}}, \${{faker.location.state()}} \${{faker.location.zipCode()}}`,
                "ShowAs": `\${{faker.helpers.arrayElement(['Busy', 'Free', 'OutOfOffice', 'Working'])}}`,
                "Type": `\${{faker.helpers.arrayElement(['Meeting', 'Call', 'Other'])}}`,
                "IsAllDayEvent": `\${{faker.helpers.arrayElement(['true', 'false'])}}`
            },
                
            "Product2": {
                "Name": `\${{faker.commerce.productName()}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "ProductCode": `\${{faker.commerce.product()}}-\${{faker.string.alphanumeric(6)}}`,
                "IsActive": `\${{faker.helpers.arrayElement(['true', 'false'])}}`,
                "Family": `\${{faker.helpers.arrayElement(['Hardware', 'Software', 'Services', 'Other'])}}`,
                "QuantityUnitOfMeasure": `\${{faker.helpers.arrayElement(['Each', 'Case', 'Box', 'Pallet'])}}`,
                "DisplayUrl": `\${{faker.internet.url()}}`,
                "ExternalId": `\${{faker.string.uuid()}}`
            },
                
            "Pricebook2": {
                "Name": `\${{ faker.company.name() + ' Price Book' }}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "IsActive": `\${{faker.helpers.arrayElement(['true', 'false'])}}`
            },
                
            "Asset": {
                "Name": `\${{faker.commerce.productName()}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "InstallDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 365)), to: (new Date()) }).toISOString().split('T')[0]}}`,
                "PurchaseDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 730)), to: (new Date().setDate(new Date().getDate() - 366)) }).toISOString().split('T')[0]}}`,
                "SerialNumber": `\${{faker.string.alphanumeric(10)}}-\${{faker.string.numeric(6)}}`,
                "Status": `\${{faker.helpers.arrayElement(['Purchased', 'Shipped', 'Installed', 'Registered'])}}`,
                "Price": `|
                    \${{ faker.finance.amount({min: 0, max: 99999, dec: 2}) }}`,
                "Quantity": `\${{faker.string.numeric(2)}}`
            },
                
            "Contract": {
                "Status": `\${{faker.helpers.arrayElement(['Draft', 'In Approval Process', 'Activated', 'Terminated'])}}`,
                "StartDate": `|
                    \${{faker.date.between({from: (new Date().setDate(new Date().getDate() - 30)), to: (new Date().setDate(new Date().getDate() + 90)) }).toISOString().split('T')[0]}}`,
                "ContractTerm": `\${{faker.string.numeric(2)}}`,
                "OwnerExpirationNotice": `\${{faker.helpers.arrayElement(['15', '30', '45', '60', '90'])}}`,
                "Description": `\${{faker.lorem.paragraph()}}`,
                "BillingStreet": `\${{faker.location.streetAddress()}}`,
                "BillingCity": `\${{faker.location.city()}}`,
                "BillingState": `\${{faker.location.state()}}`,
                "BillingPostalCode": `\${{faker.location.zipCode()}}`,
                "BillingCountry": `\${{faker.location.country()}}`,
                "ShippingStreet": `\${{faker.location.streetAddress()}}`,
                "ShippingCity": `\${{faker.location.city()}}`,
                "ShippingState": `\${{faker.location.state()}}`,
                "ShippingPostalCode": `\${{faker.location.zipCode()}}`,
                "ShippingCountry": `\${{faker.location.country()}}`,
                "SpecialTerms": `\${{faker.lorem.paragraph()}}`
            }
            
        };
    
    
        return salesforceFakerMappings;
    
    }

    getStandardAndGlobalValueSetTODOPlaceholderWithExample():string {

        const emptyPicklistXMLDetailRecipePlaceholder = `### TODO: POSSIBLE GLOBAL OR STANDARD VALUE SET USED FOR THIS PICKLIST AS DETAILS ARE NOT IN FIELD XML MARKUP -- FIND ASSOCIATED VALUE SET AND REPALCE COMMA SEPARATED FRUITS WITH VALUE SET OPTIONS: \${{ faker.helpers.arrayElement(['banana', 'orange', 'apple']) }}`;
        return emptyPicklistXMLDetailRecipePlaceholder;

    }

    getMultipicklistTODOPlaceholderWithExample():string {

        const emptyMultiSelectXMLDetailPlaceholder = `### TODO: POSSIBLE GLOBAL OR STANDARD VALUE SET USED FOR THIS MULTIPICKLIST AS DETAILS ARE NOT IN FIELD XML MARKUP -- FIND ASSOCIATED VALUE SET AND REPLACE COMMA SEPARATED FRUITS WITH VALUE SET OPTIONS: \${{ (faker.helpers.arrayElements(['apple', 'orange', 'banana']) ).join(';') }}`;
        return emptyMultiSelectXMLDetailPlaceholder;

    }

    buildTextRecipeValueWithLength(length: number): string {
        return `${this.openingRecipeSyntax} faker.lorem.text(${length}).substring(0, ${length}) ${this.closingRecipeSyntax}`;
    }

    /*
        A double holds every whole number up to 15 digits; past that faker.number.int and
        faker.finance.amount round away the low digits and the cents (#594). A wider field draws
        its digits as a BigInt, as snowfakery's arbitrary-precision integers already do.
    */
    static readonly MAX_DIGITS_LEFT_OF_DECIMAL_A_DOUBLE_HOLDS = 15;

    private buildExactDigitsRecipeValue(digitsLeftOfDecimal: number, scale: number): string {

        const wholeDigits = `faker.number.bigInt({min: 0n, max: ${'9'.repeat(digitsLeftOfDecimal)}n})`;
        const exactDigitsExpression = scale === 0
            ? `${wholeDigits}.toString()`
            : `${wholeDigits} + '.' + faker.string.numeric({length: ${scale}, allowLeadingZeros: true})`;

        return `|
            ${this.openingRecipeSyntax} ${exactDigitsExpression} ${this.closingRecipeSyntax}`;

    }

    buildNumericRecipeValueWithPrecisionAndScale(precision: number, scale?: number): string {

        const effectiveScale = scale ?? 0;
        if ( precision - effectiveScale > FakerJSRecipeFakerService.MAX_DIGITS_LEFT_OF_DECIMAL_A_DOUBLE_HOLDS ) {
            return this.buildExactDigitsRecipeValue(precision - effectiveScale, effectiveScale);
        }
        const maxNumbersLeftOfDecimal = '9'.repeat(precision - effectiveScale);

        if (effectiveScale === 0) {
            return `|
            ${this.openingRecipeSyntax} faker.number.int({min: 0, max: ${maxNumbersLeftOfDecimal}}) ${this.closingRecipeSyntax}`;
        } else {
            return `|
            ${this.openingRecipeSyntax} faker.finance.amount({min: 0, max: ${maxNumbersLeftOfDecimal}, dec: ${effectiveScale}}) ${this.closingRecipeSyntax}`;
        }

    }

    buildCurrencyRecipeValueWithPrecisionAndScale(precision: number, scale?: number): string {
        // Special handling for currency fields - use full precision as left_digits

        const effectiveScale = scale ?? 0;
        if ( precision - effectiveScale > FakerJSRecipeFakerService.MAX_DIGITS_LEFT_OF_DECIMAL_A_DOUBLE_HOLDS ) {
            return this.buildExactDigitsRecipeValue(precision - effectiveScale, effectiveScale);
        }
        const maxNumbersLeftOfDecimal = '9'.repeat(precision - effectiveScale);

        return `|
            ${this.openingRecipeSyntax} faker.finance.amount({min: 0, max: ${maxNumbersLeftOfDecimal}, dec: ${effectiveScale}}) ${this.closingRecipeSyntax}`;

    }

    buildConstrainedExpression(fieldType: string, constraint: ResolvedRecipeFieldConstraint): string {

        if ( RecipeFieldConstraint.getConstraintKind(fieldType) !== constraint.kind ) {
            throw new Error(`A ${constraint.kind} constraint does not apply to a ${fieldType} field.`);
        }

        if ( constraint.kind === 'number' ) {
            return constraint.scale === 0
                ? `${this.openingRecipeSyntax} faker.number.int({min: ${constraint.min}, max: ${constraint.max}}) ${this.closingRecipeSyntax}`
                : `${this.openingRecipeSyntax} faker.finance.amount({min: ${constraint.min}, max: ${constraint.max}, dec: ${constraint.scale}}) ${this.closingRecipeSyntax}`;
        }

        if ( constraint.kind === 'length' ) {
            // SPACED, BECAUSE THE PROCESSOR ENDS AN EXPRESSION AT THE FIRST "}}" IT FINDS
            return `${this.openingRecipeSyntax} faker.string.alpha({ length: { min: ${constraint.min}, max: ${constraint.max} } }) ${this.closingRecipeSyntax}`;
        }

        const isoFormat = fieldType === 'DateTime' ? '.toISOString()' : `.toISOString().split('T')[0]`;
        return `${this.openingRecipeSyntax} faker.date.between({from: ${this.buildDateBoundExpression(constraint.from, fieldType === 'Date')}, to: ${this.buildDateBoundExpression(constraint.to, fieldType === 'Date')}})${isoFormat} ${this.closingRecipeSyntax}`;

    }

    /*
        A relative bound is measured when the recipe runs, not when the cockpit wrote it. For a Date
        field it is that day's UTC midnight, as snowfakery's date_between reads it: "today" measured
        to the instant would fall after a fixed bound of today's date, and faker refuses from > to.
    */
    private buildDateBoundExpression(dateBound: RecipeFieldConstraintDateBound, isDateOnly: boolean): string {
        if ( !( 'relativeDays' in dateBound ) ) {
            return `new Date('${dateBound.utcDateTime}Z')`;
        }
        return isDateOnly
            ? `new Date((Math.floor(Date.now() / 86400000) + ${dateBound.relativeDays}) * 86400000)`
            : `new Date(Date.now() + ${dateBound.relativeDays} * 86400000)`;
    }


    /*
        One piece per atom, joined with "+". A class of letters, digits and "_" goes to
        faker.helpers.fromRegExp as a class it parses exactly ([0-9]{3}); a literal is a JS string;
        any other set is drawn with faker.string.fromCharacters, because fromRegExp reads only a few
        punctuation characters inside a class and skips the rest. Every literal and set goes through
        the picklist escaper, so no character of the pattern can end the string it is written in.
    */
    buildRegexExpression(regexAtoms: IValidationRuleRegexAtom[]): string | undefined {

        if ( regexAtoms.length === 0 ) {
            return undefined;
        }

        const pieces: string[] = [];
        let pendingLiteral = '';
        const flushLiteral = () => {
            if ( pendingLiteral !== '' ) {
                pieces.push(`'${FakerJSRecipeFakerService.escapePicklistValueForJavaScriptString(pendingLiteral, "'")}'`);
                pendingLiteral = '';
            }
        };

        regexAtoms.forEach(regexAtom => {

            if ( regexAtom.characters.length === 1 && regexAtom.min === regexAtom.max ) {
                pendingLiteral += regexAtom.characters.repeat(regexAtom.min);
                return;
            }
            flushLiteral();

            const repeat = regexAtom.min === regexAtom.max ? `${regexAtom.min}` : `${regexAtom.min},${regexAtom.max}`;
            const escapedCharacters = FakerJSRecipeFakerService.escapePicklistValueForJavaScriptString(regexAtom.characters, "'");

            if ( regexAtom.characters.length === 1 ) {
                pieces.push(`'${escapedCharacters}'.repeat(faker.number.int({min: ${regexAtom.min}, max: ${regexAtom.max}}))`);
            } else if ( /^[A-Za-z0-9_]+$/.test(regexAtom.characters) ) {
                pieces.push(`faker.helpers.fromRegExp('[${FakerJSRecipeFakerService.buildRegExpCharacterClass(regexAtom.characters)}]{${repeat}}')`);
            } else {
                pieces.push(`faker.string.fromCharacters('${escapedCharacters}', {min: ${regexAtom.min}, max: ${regexAtom.max}})`);
            }

        });
        flushLiteral();

        return `${this.openingRecipeSyntax} ${pieces.join(' + ')} ${this.closingRecipeSyntax}`;

    }

    // "0123456789_abc" IS "0-9_a-c": A RUN OF THREE OR MORE CONSECUTIVE DIGITS OR SAME-CASE LETTERS BECOMES A RANGE
    static buildRegExpCharacterClass(characters: string): string {

        const codePoints = [...new Set(characters)].map(character => character.charCodeAt(0)).sort((first, second) => first - second);
        const sameRun = (first: number, second: number) => second === first + 1
            && /[0-9]/.test(String.fromCharCode(first)) === /[0-9]/.test(String.fromCharCode(second))
            && /[A-Z]/.test(String.fromCharCode(first)) === /[A-Z]/.test(String.fromCharCode(second))
            && /[a-z]/.test(String.fromCharCode(first)) === /[a-z]/.test(String.fromCharCode(second));

        let characterClass = '';
        for ( let runStart = 0; runStart < codePoints.length; ) {
            let runEnd = runStart;
            while ( runEnd + 1 < codePoints.length && sameRun(codePoints[runEnd], codePoints[runEnd + 1]) && String.fromCharCode(codePoints[runEnd + 1]) !== '_' ) {
                runEnd++;
            }
            characterClass += runEnd - runStart >= 2
                ? `${String.fromCharCode(codePoints[runStart])}-${String.fromCharCode(codePoints[runEnd])}`
                : codePoints.slice(runStart, runEnd + 1).map(codePoint => String.fromCharCode(codePoint)).join('');
            runStart = runEnd + 1;
        }
        return characterClass;

    }

}
