import { SOQLTemplateService } from '../SOQLTemplateService';
import { ObjectInfoWrapper } from '../../ObjectInfoWrapper/ObjectInfoWrapper';
import { ObjectInfo } from '../../ObjectInfoWrapper/ObjectInfo';
import { FieldInfo } from '../../ObjectInfoWrapper/FieldInfo';
import { RelationshipDetail } from '../../ObjectInfoWrapper/RelationshipTypes';

import * as matchers from 'jest-extended';
expect.extend(matchers);


function buildMockWrapper(objects: Record<string, {
    fields: Array<{ name: string; label: string; type: string; referenceTo?: string }>;
    childRefs?: Record<string, string[]>;
    recordTypes?: Record<string, { DeveloperName: string; PicklistFieldSectionsToPicklistDetail: Record<string, string[]> }>;
}>): ObjectInfoWrapper {

    const wrapper = new ObjectInfoWrapper();

    for (const [objectName, config] of Object.entries(objects)) {
        wrapper.addKeyToObjectInfoMap(objectName);
        const objectInfo = wrapper.ObjectToObjectInfoMap[objectName];

        objectInfo.Fields = config.fields.map(f =>
            FieldInfo.create(objectName, f.name, f.label, f.type, [], null, f.referenceTo ?? null, null)
        );

        const relDetail: RelationshipDetail = {
            objectApiName: objectName,
            level: 0,
            childObjectToFieldReferences: config.childRefs ?? {},
            parentObjectToFieldReferences: {},
            isProcessed: true,
        };
        objectInfo.RelationshipDetail = relDetail;

        if (config.recordTypes) {
            objectInfo.RecordTypesMap = config.recordTypes as any;
        }
    }

    return wrapper;

}


describe('SOQLTemplateService', () => {

    describe('buildSelectAllQuery', () => {

        it('includes Id plus all field names', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [
                    { name: 'Name', label: 'Name', type: 'Text' },
                    { name: 'Phone', label: 'Phone', type: 'Phone' },
                ]}
            });
            const result = SOQLTemplateService.buildSelectAllQuery('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toContain('SELECT');
            expect(result).toContain('Id');
            expect(result).toContain('Name');
            expect(result).toContain('Phone');
            expect(result).toContain('FROM Account');
        });

        it('handles object with no fields — only includes Id', () => {
            const wrapper = buildMockWrapper({ Account: { fields: [] } });
            const result = SOQLTemplateService.buildSelectAllQuery('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toContain('Id');
            expect(result).toContain('FROM Account');
        });

    });


    describe('getRelationshipNameFromField', () => {

        it('derives relationship name from a standard Salesforce lookup field ending in Id', () => {
            const field = FieldInfo.create('Contact', 'AccountId', 'Account', 'Lookup', [], null, 'Account', null);
            expect(SOQLTemplateService.getRelationshipNameFromField(field)).toBe('Account');
        });

        it('derives relationship name from a custom lookup field ending in __c', () => {
            const field = FieldInfo.create('Child__c', 'Parent_Object__c', 'Parent', 'Lookup', [], null, 'Parent_Object__c', null);
            expect(SOQLTemplateService.getRelationshipNameFromField(field)).toBe('Parent_Object__r');
        });

        it('changes only the __c a custom lookup ends in, so a namespace or name that starts with c keeps its own', () => {
            expect(SOQLTemplateService.getRelationshipNameFromField({ fieldName: 'ns__cool_Parent__c' })).toBe('ns__cool_Parent__r');
        });

        it('returns the fieldName unchanged for unrecognized patterns', () => {
            const field = FieldInfo.create('Obj__c', 'SomeField', 'Some Field', 'Lookup', [], null, null, null);
            expect(SOQLTemplateService.getRelationshipNameFromField(field)).toBe('SomeField');
        });

    });


    describe('deriveChildRelationshipName', () => {

        it('pluralizes standard object names', () => {
            expect(SOQLTemplateService.deriveChildRelationshipName('Contact')).toBe('Contacts');
        });

        it('adds __r suffix and pluralizes custom objects', () => {
            expect(SOQLTemplateService.deriveChildRelationshipName('Custom_Object__c')).toBe('Custom_Objects__r');
        });

    });


    describe('buildChildToParentQueries', () => {

        it('generates one query per lookup field', () => {
            const wrapper = buildMockWrapper({
                Contact: { fields: [
                    { name: 'FirstName', label: 'First Name', type: 'Text' },
                    { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                ]},
                Account: { fields: [
                    { name: 'Name', label: 'Name', type: 'Text' },
                    { name: 'Industry', label: 'Industry', type: 'Picklist' },
                ]},
            });

            const result = SOQLTemplateService.buildChildToParentQueries('Contact', wrapper.ObjectToObjectInfoMap['Contact'], wrapper);
            expect(result).toHaveLength(1);
            expect(result[0]).toContain('AccountId');
            expect(result[0]).toContain('Account.Name');
            expect(result[0]).toContain('FROM Contact');
        });

        it('returns empty array when object has no lookup fields', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
            });
            const result = SOQLTemplateService.buildChildToParentQueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(0);
        });

        it('omits parent field traversals when parent object is not in the wrapper', () => {
            const wrapper = buildMockWrapper({
                Contact: { fields: [
                    { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                ]},
            });
            const result = SOQLTemplateService.buildChildToParentQueries('Contact', wrapper.ObjectToObjectInfoMap['Contact'], wrapper);
            expect(result).toHaveLength(1);
            expect(result[0]).toContain('AccountId');
            expect(result[0]).not.toContain('Account.Name');
        });

        it('treats a Hierarchy field with a parent (Account.ParentId, #400) as a lookup, and never traverses through one', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [
                    { name: 'Name', label: 'Name', type: 'Text' },
                    { name: 'ParentId', label: 'Parent Account', type: 'Hierarchy', referenceTo: 'Account' },
                ]},
            });
            const result = SOQLTemplateService.buildChildToParentQueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(1);
            expect(result[0]).toContain('-- Hierarchy to Account via ParentId');
            expect(result[0]).toContain('Parent.Name');
            expect(result[0]).not.toContain('Parent.ParentId');
        });

        it('skips lookup fields with no referenceTo', () => {
            const wrapper = buildMockWrapper({
                Contact: { fields: [
                    { name: 'SomeLookup__c', label: 'Some Lookup', type: 'Lookup' },
                ]},
            });
            const result = SOQLTemplateService.buildChildToParentQueries('Contact', wrapper.ObjectToObjectInfoMap['Contact'], wrapper);
            expect(result).toHaveLength(0);
        });

    });


    describe('buildParentToChildSubqueries', () => {

        it('generates a subquery for each child object reference', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                    childRefs: { Contact: ['AccountId'] },
                },
                Contact: { fields: [
                    { name: 'FirstName', label: 'First Name', type: 'Text' },
                    { name: 'Email', label: 'Email', type: 'Email' },
                ]},
            });

            const result = SOQLTemplateService.buildParentToChildSubqueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(1);
            expect(result[0]).toContain('FROM Account');
            expect(result[0]).toContain('AccountId');
            expect(result[0]).toContain('FirstName');
            expect(result[0]).toContain('Email');
        });

        it('returns empty array when object has no child references', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
            });
            const result = SOQLTemplateService.buildParentToChildSubqueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(0);
        });

        it('returns empty array when RelationshipDetail is undefined', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
            });
            wrapper.ObjectToObjectInfoMap['Account'].RelationshipDetail = undefined;
            const result = SOQLTemplateService.buildParentToChildSubqueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(0);
        });

        it('skips child objects that are not present in the wrapper', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                    childRefs: { UnknownObject__c: ['Account__c'] },
                },
            });
            const result = SOQLTemplateService.buildParentToChildSubqueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);
            expect(result).toHaveLength(0);
        });

    });


    describe('buildRecordTypeFilteredQueries', () => {

        it('generates one query per record type', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                    recordTypes: {
                        Customer: { DeveloperName: 'Customer', PicklistFieldSectionsToPicklistDetail: {} },
                        Partner: { DeveloperName: 'Partner', PicklistFieldSectionsToPicklistDetail: {} },
                    },
                },
            });
            const result = SOQLTemplateService.buildRecordTypeFilteredQueries('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toHaveLength(2);
            expect(result.some(q => q.includes("'Customer'"))).toBeTrue();
            expect(result.some(q => q.includes("'Partner'"))).toBeTrue();
            expect(result.every(q => q.includes('WHERE RecordType.DeveloperName'))).toBeTrue();
        });

        it('returns empty array when no record types exist', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
            });
            const result = SOQLTemplateService.buildRecordTypeFilteredQueries('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toHaveLength(0);
        });

        it('excludes lookup fields from the select list', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [
                        { name: 'Name', label: 'Name', type: 'Text' },
                        { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                    ],
                    recordTypes: {
                        Customer: { DeveloperName: 'Customer', PicklistFieldSectionsToPicklistDetail: {} },
                    },
                },
            });
            const result = SOQLTemplateService.buildRecordTypeFilteredQueries('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result[0]).not.toContain('AccountId');
        });

    });


    describe('buildSOSLTemplate', () => {

        it('includes only text-type fields in the RETURNING clause', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [
                    { name: 'Name', label: 'Name', type: 'Text' },
                    { name: 'Phone', label: 'Phone', type: 'Phone' },
                    { name: 'Amount__c', label: 'Amount', type: 'Currency' },
                    { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                ]},
            });
            const result = SOQLTemplateService.buildSOSLTemplate('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toContain('FIND {searchTerm} IN ALL FIELDS');
            expect(result).toContain('RETURNING Account(');
            expect(result).toContain('Name');
            expect(result).toContain('Phone');
            expect(result).not.toContain('Amount__c');
            expect(result).not.toContain('AccountId');
        });

        it('returns template with only Id when no text fields exist', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [
                    { name: 'Amount__c', label: 'Amount', type: 'Currency' },
                ]},
            });
            const result = SOQLTemplateService.buildSOSLTemplate('Account', wrapper.ObjectToObjectInfoMap['Account']);
            expect(result).toContain('RETURNING Account(Id)');
        });

    });


    describe('generateSOQLTemplateMarkdown', () => {

        it('includes SOQL/SOSL section headers but not Mermaid ERD', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdown(wrapper, '2024-01-01T00-00-00');
            expect(result).toContain('# SOQL & SOSL Query Templates');
            expect(result).toContain('## Account');
            expect(result).toContain('### Base Query');
            expect(result).toContain('### SOSL Template');
            expect(result).not.toContain('## Entity Relationship Diagram');
            expect(result).not.toContain('```mermaid');
            expect(result).not.toContain('erDiagram');
        });

        it('includes the timestamp in the output', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [] }
            });
            const timestamp = '2024-06-15T12-30-00';
            const result = SOQLTemplateService.generateSOQLTemplateMarkdown(wrapper, timestamp);
            expect(result).toContain(timestamp);
        });

        it('includes a section for each object in the wrapper', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] },
                Contact: { fields: [{ name: 'FirstName', label: 'First Name', type: 'Text' }] },
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdown(wrapper, '2024-01-01T00-00-00');
            expect(result).toContain('## Account');
            expect(result).toContain('## Contact');
        });

        it('includes relationship sections when lookups exist', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                    childRefs: { Contact: ['AccountId'] },
                },
                Contact: { fields: [
                    { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                ]},
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdown(wrapper, '2024-01-01T00-00-00');
            expect(result).toContain('### Child-to-Parent Queries');
            expect(result).toContain('### Parent-to-Child Queries');
        });

    });


    describe('generateSOQLTemplateMarkdownForTree', () => {

        it('only includes sections for objects in the specified tree', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] },
                Contact: { fields: [{ name: 'FirstName', label: 'First Name', type: 'Text' }] },
                Opportunity: { fields: [{ name: 'StageName', label: 'Stage', type: 'Text' }] },
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(
                wrapper, ['Account', 'Contact'], '2024-01-01T00-00-00'
            );
            expect(result).toContain('## Account');
            expect(result).toContain('## Contact');
            expect(result).not.toContain('## Opportunity');
        });

        it('does not include ERD content in the SOQL template', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] },
                Contact: { fields: [{ name: 'FirstName', label: 'First Name', type: 'Text' }] },
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(
                wrapper, ['Account', 'Contact'], '2024-01-01T00-00-00'
            );
            expect(result).not.toContain('erDiagram');
            expect(result).not.toContain('```mermaid');
        });

        it('excludes parent-to-child subqueries for children outside the tree', () => {
            const wrapper = buildMockWrapper({
                Account: {
                    fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                    childRefs: { Contact: ['AccountId'], Opportunity: ['AccountId'] },
                },
                Contact: { fields: [{ name: 'FirstName', label: 'First Name', type: 'Text' }] },
                Opportunity: { fields: [{ name: 'StageName', label: 'Stage', type: 'Text' }] },
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(
                wrapper, ['Account', 'Contact'], '2024-01-01T00-00-00'
            );
            expect(result).toContain('Contact');
            expect(result).not.toContain('Opportunity');
        });

        it('gracefully handles object names not found in the full wrapper', () => {
            const wrapper = buildMockWrapper({
                Account: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] },
            });
            const result = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(
                wrapper, ['Account', 'NonExistentObject__c'], '2024-01-01T00-00-00'
            );
            expect(result).toContain('## Account');
            expect(result).not.toContain('## NonExistentObject__c');
        });

    });


});

describe('SOQLTemplateService selects a person\'s compound Name, which is never a recipe field (#114)', () => {

    const buildPersonWrapper = () => buildMockWrapper({
        Account: {
            fields: [{ name: 'Industry', label: 'Industry', type: 'Text' }],
            childRefs: { Contact: ['AccountId'] }
        },
        Contact: {
            fields: [
                { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
                { name: 'OtherAddress', label: 'Other Address', type: 'Text' },
                { name: 'ReportsToId', label: 'Reports To', type: 'Lookup', referenceTo: 'Contact' }
            ],
            recordTypes: { Partner: { DeveloperName: 'Partner', PicklistFieldSectionsToPicklistDetail: {} } }
        }
    });

    it.each(['Contact', 'Lead', 'Individual'])('%s with no Name field gets Name', (objectApiName) => {

        const wrapper = buildMockWrapper({ [objectApiName]: { fields: [] } });

        expect(SOQLTemplateService.getCompoundNameFieldNames(objectApiName, wrapper.ObjectToObjectInfoMap[objectApiName])).toEqual(['Name']);

    });

    it('an object that is not person-style, or one that has its own Name field, gets nothing added', () => {

        const wrapper = buildMockWrapper({
            Account: { fields: [] },
            Individual: { fields: [{ name: 'Name', label: 'Name', type: 'Text' }] }
        });

        expect(SOQLTemplateService.getCompoundNameFieldNames('Account', wrapper.ObjectToObjectInfoMap['Account'])).toEqual([]);
        expect(SOQLTemplateService.getCompoundNameFieldNames('Individual', wrapper.ObjectToObjectInfoMap['Individual'])).toEqual([]);
        expect(SOQLTemplateService.getCompoundNameFieldNames('Contact', undefined)).toEqual(['Name']);
        expect(SOQLTemplateService.buildSelectAllQuery('Individual', wrapper.ObjectToObjectInfoMap['Individual'])).toBe('SELECT Id,\n       Name\nFROM Individual');

    });

    it('the select-all and record type queries select Name straight after Id', () => {

        const contactInfo = buildPersonWrapper().ObjectToObjectInfoMap['Contact'];

        expect(SOQLTemplateService.buildSelectAllQuery('Contact', contactInfo))
            .toBe('SELECT Id,\n       Name,\n       AccountId,\n       OtherAddress,\n       ReportsToId,\n       MailingAddress\nFROM Contact');
        expect(SOQLTemplateService.buildRecordTypeFilteredQueries('Contact', contactInfo)[0])
            .toContain('SELECT Id,\n       Name,\n       OtherAddress,\n       MailingAddress\nFROM Contact');

    });

    it('a lookup to a person object traverses to its Name', () => {

        const wrapper = buildPersonWrapper();
        const queries = SOQLTemplateService.buildChildToParentQueries('Contact', wrapper.ObjectToObjectInfoMap['Contact'], wrapper);

        expect(queries[1]).toContain('ReportsTo.Name,\n       ReportsTo.OtherAddress');
        expect(queries[0]).not.toContain('Account.Name');

    });

    it('a subquery over a person child selects its Name', () => {

        const wrapper = buildPersonWrapper();
        const queries = SOQLTemplateService.buildParentToChildSubqueries('Account', wrapper.ObjectToObjectInfoMap['Account'], wrapper);

        expect(queries[0]).toContain('(SELECT Id, Name, OtherAddress');

    });

});


describe('SOQLTemplateService leaves out a name that is not a Salesforce api name (#164)', () => {

    const HOSTILE_LINE = 'Evil\nDELETE FROM Account';

    it('writes no query for a record type the recipe refuses, and still writes the valid one', () => {
        const wrapper = buildMockWrapper({
            Account: {
                fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                recordTypes: {
                    Customer: { DeveloperName: 'Customer', PicklistFieldSectionsToPicklistDetail: {} },
                    [HOSTILE_LINE]: { DeveloperName: HOSTILE_LINE, PicklistFieldSectionsToPicklistDetail: {} },
                },
            },
        });
        const result = SOQLTemplateService.buildRecordTypeFilteredQueries('Account', wrapper.ObjectToObjectInfoMap['Account']);
        expect(result).toHaveLength(1);
        expect(result[0]).toContain("'Customer'");
        expect(result.join('\n')).not.toContain('DELETE');
    });

    it('writes no record type query when every record type is refused', () => {
        const wrapper = buildMockWrapper({
            Account: {
                fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
                recordTypes: { [HOSTILE_LINE]: { DeveloperName: HOSTILE_LINE, PicklistFieldSectionsToPicklistDetail: {} } },
            },
        });
        expect(SOQLTemplateService.buildRecordTypeFilteredQueries('Account', wrapper.ObjectToObjectInfoMap['Account'])).toEqual([]);
    });

    it('leaves a refused field out of every query and the SOSL template', () => {
        const wrapper = buildMockWrapper({
            Account: {
                fields: [
                    { name: 'Name', label: 'Name', type: 'Text' },
                    { name: HOSTILE_LINE, label: 'Evil', type: 'Text' },
                ],
                recordTypes: { Customer: { DeveloperName: 'Customer', PicklistFieldSectionsToPicklistDetail: {} } },
            },
        });
        const markdown = SOQLTemplateService.generateSOQLTemplateMarkdown(wrapper, '2026-10-01');
        expect(markdown).toContain('Name');
        expect(markdown).not.toContain('DELETE');
    });

    it('writes no child-to-parent query for a lookup whose referenceTo is refused', () => {
        const wrapper = buildMockWrapper({
            Contact: { fields: [
                { name: 'FirstName', label: 'First Name', type: 'Text' },
                { name: 'Evil__c', label: 'Evil', type: 'Lookup', referenceTo: HOSTILE_LINE },
                { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
            ]},
        });
        const result = SOQLTemplateService.buildChildToParentQueries('Contact', wrapper.ObjectToObjectInfoMap['Contact'], wrapper);
        expect(result).toHaveLength(1);
        expect(result[0]).toContain('to Account via AccountId');
        expect(result.join('\n')).not.toContain('DELETE');
    });

});


describe('SOQLTemplateService.listTreeQueries (#367)', () => {

    const buildTreeWrapper = () => buildMockWrapper({
        Account: {
            fields: [{ name: 'Name', label: 'Name', type: 'Text' }],
            childRefs: { Contact: ['AccountId'], Opportunity: ['AccountId'] },
            recordTypes: {
                Customer: { DeveloperName: 'Customer', PicklistFieldSectionsToPicklistDetail: {} },
                Partner: { DeveloperName: 'Partner', PicklistFieldSectionsToPicklistDetail: {} },
            },
        },
        Contact: {
            fields: [
                { name: 'LastName', label: 'Last Name', type: 'Text' },
                { name: 'AccountId', label: 'Account', type: 'Lookup', referenceTo: 'Account' },
            ],
        },
        Opportunity: { fields: [{ name: 'StageName', label: 'Stage', type: 'Text' }] },
    });

    it('lists every query the tree markdown holds, by object in name order and kind in markdown order', () => {
        const wrapper = buildTreeWrapper();
        const treeQueries = SOQLTemplateService.listTreeQueries(wrapper, ['Contact', 'Account']);

        expect(treeQueries.map(treeQuery => treeQuery.queryKey)).toEqual([
            'Account:base:0',
            'Account:parentToChild:0',
            'Account:recordType:0',
            'Account:recordType:1',
            'Contact:base:0',
            'Contact:childToParent:0',
        ]);
    });

    it('holds the same query text the markdown writes, with each "--" line moved into its notes', () => {
        const wrapper = buildTreeWrapper();
        const treeObjectNames = ['Account', 'Contact'];
        const markdown = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(wrapper, treeObjectNames, '2024-01-01T00-00-00');
        const treeQueries = SOQLTemplateService.listTreeQueries(wrapper, treeObjectNames);

        treeQueries.forEach(treeQuery => {
            const markdownBlock = [...treeQuery.notes.map(note => `-- ${note}`), treeQuery.text].join('\n');
            expect(markdown).toContain('```sql\n' + markdownBlock + '\n```');
            expect(treeQuery.text).not.toContain('--');
            expect(treeQuery.text).toStartWith('SELECT ');
        });

        const recordTypeQuery = treeQueries.find(treeQuery => treeQuery.queryKey === 'Account:recordType:1');
        expect(recordTypeQuery?.notes).toEqual(['Record Type: Partner']);
        expect(recordTypeQuery?.text).toContain("WHERE RecordType.DeveloperName = 'Partner'");
    });

    it('leaves out a child outside the tree and an object the wrapper does not hold', () => {
        const wrapper = buildTreeWrapper();
        const treeQueries = SOQLTemplateService.listTreeQueries(wrapper, ['Account', 'Missing__c', 'Account']);

        expect(treeQueries.every(treeQuery => treeQuery.objectApiName === 'Account')).toBeTrue();
        expect(treeQueries.filter(treeQuery => treeQuery.kind === 'parentToChild')).toHaveLength(0);
        expect(treeQueries.filter(treeQuery => treeQuery.kind === 'base')).toHaveLength(1);
    });

    it('never lists an object named after a prototype member', () => {
        const wrapper = buildTreeWrapper();
        expect(SOQLTemplateService.listTreeQueries(wrapper, ['constructor', 'toString'])).toEqual([]);
    });

});

describe('SOQLTemplateService selects a standard compound address, which is never a recipe field (#694)', () => {

    it('selects each of the object\'s standard addresses after its fields', () => {

        const wrapper = buildMockWrapper({ Quote: { fields: [{ name: 'BillingCity', label: 'Bill To City', type: 'Text' }] } });

        expect(SOQLTemplateService.buildSelectAllQuery('Quote', wrapper.ObjectToObjectInfoMap['Quote']))
            .toBe('SELECT Id,\n       BillingCity,\n       BillingAddress,\n       ShippingAddress,\n       QuoteToAddress,\n       AdditionalAddress\nFROM Quote');

    });

    it('selects an address once when the object already has it as a field', () => {

        const wrapper = buildMockWrapper({ Order: { fields: [{ name: 'BillingAddress', label: 'Billing Address', type: 'Address' }] } });

        expect(SOQLTemplateService.getCompoundAddressFieldNames('Order', wrapper.ObjectToObjectInfoMap['Order'])).toEqual(['ShippingAddress']);

    });

    it('selects a person account address only when its parts are recipe fields', () => {

        const businessAccount = buildMockWrapper({ Account: { fields: [] } });
        const personAccount = buildMockWrapper({ Account: { fields: [{ name: 'PersonMailingStreet', label: 'Mailing Address Street', type: 'Text' }] } });

        expect(SOQLTemplateService.getCompoundAddressFieldNames('Account', businessAccount.ObjectToObjectInfoMap['Account'])).toEqual(['BillingAddress', 'ShippingAddress']);
        expect(SOQLTemplateService.getCompoundAddressFieldNames('Account', personAccount.ObjectToObjectInfoMap['Account'])).toEqual(['BillingAddress', 'ShippingAddress', 'PersonMailingAddress']);

    });

    it('an object with no standard address gets nothing added', () => {

        expect(SOQLTemplateService.getCompoundAddressFieldNames('Widget__c', undefined)).toEqual([]);
        expect(SOQLTemplateService.getCompoundAddressFieldNames('constructor', undefined)).toEqual([]);

    });

});
