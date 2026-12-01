import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    PAGE_LAYOUT_MAX_FILE_BYTES,
    PAGE_LAYOUT_MAX_FOLDERS_VISITED,
    PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT,
    PAGE_LAYOUT_MAX_TOTAL_BYTES,
    RecipeCockpitPageLayouts
} from '../RecipeCockpitPageLayouts';
import { SfdxProjectService } from '../../SfdxProjectService/SfdxProjectService';

// NO jest.mock('vscode') IN THIS FILE: THE READER LOADING HERE AT ALL IS THE PROOF IT NEEDS NONE

/*
    #746: the fields a page layout makes required, read from the project's layout files for the
    objects asked for, with the layout names sorted with "<". A file that cannot be trusted is
    skipped; a project without layouts reads as none.
*/

const FIXTURE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'pageLayoutWorkspace');
const LAYOUTS_RELATIVE_PATH = path.join('force-app', 'main', 'default', 'layouts');

const toPlainObject = (layoutNamesByFieldApiName: Record<string, string[]> | undefined) => layoutNamesByFieldApiName ? { ...layoutNamesByFieldApiName } : undefined;

const layoutXmlRequiring = (...fieldApiNames: string[]) => [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Layout xmlns="http://soap.sforce.com/2006/04/metadata"><layoutSections><layoutColumns>',
    ...fieldApiNames.map(fieldApiName => `<layoutItems><behavior>Required</behavior><field>${fieldApiName}</field></layoutItems>`),
    '</layoutColumns></layoutSections></Layout>'
].join('\n');

describe('RecipeCockpitPageLayouts (#746)', () => {

    describe('the fixture project', () => {

        test('reads the fields each wanted object\'s layouts require, with the layout names sorted, any one layout counting', () => {

            const requiredFieldsByObject = RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, ['Account', 'Contact']);

            expect(toPlainObject(requiredFieldsByObject.get('Account'))).toEqual({
                Name: ['Account Layout'],
                Rating: ['Account Layout', 'Partner Account Layout'],
                Ghost__c: ['Account Layout']
            });
            expect(toPlainObject(requiredFieldsByObject.get('Contact'))).toEqual({
                LastName: ['Contact (Marketing) Layout'],
                Email: ['Contact (Marketing) Layout']
            });

        });

        test('reads no object it was not asked for, and no layout of another object whose name starts the same', () => {

            const openSpy = jest.spyOn(fs, 'openSync');

            const requiredFieldsByObject = RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, ['Account']);

            expect([...requiredFieldsByObject.keys()]).toEqual(['Account']);
            const readLayoutFileNames = openSpy.mock.calls.map(openCall => path.basename(String(openCall[0]))).filter(fileName => fileName.endsWith('.layout-meta.xml'));
            expect(readLayoutFileNames).toHaveLength(4);
            expect(readLayoutFileNames.every(fileName => fileName.startsWith('Account-'))).toBe(true);
            expect(readLayoutFileNames).not.toContain('AccountContactRelation-Relation Layout.layout-meta.xml');

        });

        test('reads only the layouts folders inside the package directories sfdx-project.json names', () => {

            expect(RecipeCockpitPageLayouts.findLayoutsDirectoryPaths(FIXTURE_WORKSPACE_ROOT)).toEqual([path.join(FIXTURE_WORKSPACE_ROOT, LAYOUTS_RELATIVE_PATH)]);
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, ['Account']).get('Account')).not.toHaveProperty('Industry');

        });

        test('an object with no layout file, a name that is no api name, and no object at all read as none', () => {

            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, ['Opportunity']).size).toBe(0);
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, ['../Account', '__proto__', 'constructor']).size).toBe(0);
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(FIXTURE_WORKSPACE_ROOT, []).size).toBe(0);
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields('', ['Account']).size).toBe(0);

        });

    });

    describe('one layout file', () => {

        test.each([
            ['a layout with required, edit and read-only items', layoutXmlRequiring('Name', 'Rating'), ['Name', 'Rating']],
            ['a required item named twice', layoutXmlRequiring('Rating', 'Rating'), ['Rating']],
            ['an item whose field is no api name', layoutXmlRequiring('Bad Name', '__c'), []],
            ['a behavior with spaces around it', layoutXmlRequiring('Name').replace('<behavior>Required</behavior>', '<behavior> Required </behavior>'), ['Name']],
            ['a layout with no sections', '<Layout xmlns="http://soap.sforce.com/2006/04/metadata"><label>x</label></Layout>', []],
            ['a section that is text', '<Layout><layoutSections>text</layoutSections></Layout>', []],
            ['a field or behavior holding markup', '<Layout><layoutSections><layoutColumns><layoutItems><behavior>Required</behavior><field><![CDATA[Name]]></field></layoutItems><layoutItems><behavior><b>Required</b></behavior><field>Rating</field></layoutItems></layoutColumns></layoutSections></Layout>', []],
            ['an item with no behavior, and one with no field', '<Layout><layoutSections><layoutColumns><layoutItems><field>Name</field></layoutItems><layoutItems><behavior>Required</behavior></layoutItems></layoutColumns></layoutSections></Layout>', []]
        ])('%s', (unusedCase, layoutXml, expectedFieldApiNames) => {

            expect(RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXml)).toEqual(expectedFieldApiNames);

        });

        test('an item inside a comment is not read, and an unclosed comment hides the rest', () => {

            expect(RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXmlRequiring('Name').replace('<layoutItems>', '<!-- <layoutItems><behavior>Required</behavior><field>Rating</field></layoutItems> --><layoutItems>'))).toEqual(['Name']);
            expect(RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXmlRequiring('Name', 'Rating').replace('</layoutItems>', '</layoutItems><!-- unclosed'))).toEqual(['Name']);

        });

        /*
            A crafted file is read in linear time (#754 review): the lazy regex this scan replaced
            took 2.2 s on 2 KB of whitespace after an unclosed <behavior>, and the size cap allows
            1 MB. Each shape is 1 MB; a run of a few hundred ms leaves room for a slow CI machine.
        */
        test.each([
            ['whitespace after an unclosed <behavior>', '<layoutItems><behavior>' + ' '.repeat(PAGE_LAYOUT_MAX_FILE_BYTES - 64) + '</layoutItems>'],
            ['whitespace after an unclosed <field>', '<layoutItems><behavior>Required</behavior><field>' + ' '.repeat(PAGE_LAYOUT_MAX_FILE_BYTES - 64) + '</layoutItems>'],
            ['unclosed <layoutItems> tags', '<layoutItems>'.repeat(Math.floor(PAGE_LAYOUT_MAX_FILE_BYTES / 13))],
            ['unclosed <behavior> tags in one item', '<layoutItems>' + '<behavior>'.repeat(Math.floor(PAGE_LAYOUT_MAX_FILE_BYTES / 10)) + '</layoutItems>'],
            ['unclosed comments', '<!--'.repeat(Math.floor(PAGE_LAYOUT_MAX_FILE_BYTES / 4))],
            ['items of whitespace', ('<layoutItems><behavior>Required ' + ' '.repeat(40) + '</behavior><field>Name</field></layoutItems>').repeat(Math.floor(PAGE_LAYOUT_MAX_FILE_BYTES / 110))],
            ['thousands of different required fields', Array.from({ length: Math.floor(PAGE_LAYOUT_MAX_FILE_BYTES / 80) }, (unusedItem, itemIndex) => `<layoutItems><behavior>Required</behavior><field>F${itemIndex}__c</field></layoutItems>`).join('')]
        ])('a 1 MB layout of %s is read in linear time', (unusedShape, layoutBody) => {

            const layoutXml = '<Layout>' + layoutBody + '</Layout>';
            const scanStart = process.hrtime.bigint();

            RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXml);
            RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXml.slice(0, -'</Layout>'.length));

            expect(Number(process.hrtime.bigint() - scanStart) / 1e6).toBeLessThan(1000);

        });

        test.each([
            ['malformed XML', '<Layout><layoutSections>'],
            ['another metadata type', '<CustomObject><fields/></CustomObject>'],
            ['empty text', '']
        ])('%s is not a layout', (unusedCase, layoutXml) => {

            expect(RecipeCockpitPageLayouts.readRequiredFieldApiNames(layoutXml)).toBeUndefined();

        });

        test.each([
            ['Account Layout', 'Account Layout'],
            ['Contact %28Marketing%29 Layout', 'Contact (Marketing) Layout'],
            ['Bad %E0%A4%A Layout', 'Bad %E0%A4%A Layout'],
            ['   ', '']
        ])('the layout name "%s" reads as "%s"', (encodedLayoutName, expectedLayoutName) => {

            expect(RecipeCockpitPageLayouts.readLayoutName(encodedLayoutName)).toBe(expectedLayoutName);

        });

    });

    describe('files that cannot be trusted, in a copy of the project', () => {

        let workspaceRoot: string;
        let layoutsDirectoryPath: string;

        beforeEach(() => {
            workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-page-layouts-'));
            layoutsDirectoryPath = path.join(workspaceRoot, LAYOUTS_RELATIVE_PATH);
            fs.mkdirSync(layoutsDirectoryPath, { recursive: true });
            fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }));
            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Account Layout.layout-meta.xml'), layoutXmlRequiring('Name'));
        });

        afterEach(() => {
            fs.rmSync(workspaceRoot, { recursive: true, force: true });
        });

        test('an oversized layout is skipped, and the others still read', () => {

            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Huge Layout.layout-meta.xml'), layoutXmlRequiring('Rating') + ' '.repeat(PAGE_LAYOUT_MAX_FILE_BYTES));

            expect(toPlainObject(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account'))).toEqual({ Name: ['Account Layout'] });

        });

        test('a linked layout file and a linked layouts folder are not followed', () => {

            const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-page-layouts-outside-'));
            try {
                fs.writeFileSync(path.join(outsideRoot, 'Account-Linked Layout.layout-meta.xml'), layoutXmlRequiring('Rating'));
                fs.symlinkSync(path.join(outsideRoot, 'Account-Linked Layout.layout-meta.xml'), path.join(layoutsDirectoryPath, 'Account-Linked Layout.layout-meta.xml'));
                fs.mkdirSync(path.join(workspaceRoot, 'force-app', 'other'));
                fs.symlinkSync(outsideRoot, path.join(workspaceRoot, 'force-app', 'other', 'layouts'));

                expect(RecipeCockpitPageLayouts.findLayoutsDirectoryPaths(workspaceRoot)).toEqual([layoutsDirectoryPath]);
                expect(toPlainObject(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account'))).toEqual({ Name: ['Account Layout'] });
            } finally {
                fs.rmSync(outsideRoot, { recursive: true, force: true });
            }

        });

        test('readLayoutFile refuses a folder and a link, even one swapped in after the folder was listed', () => {

            const layoutFilePath = path.join(layoutsDirectoryPath, 'Account-Account Layout.layout-meta.xml');
            const linkPath = path.join(layoutsDirectoryPath, 'Account-Swapped Layout.layout-meta.xml');
            fs.symlinkSync(layoutFilePath, linkPath);

            expect(RecipeCockpitPageLayouts.readLayoutFile(layoutsDirectoryPath)).toBeUndefined();
            expect(RecipeCockpitPageLayouts.readLayoutFile(linkPath)).toBeUndefined();
            expect(RecipeCockpitPageLayouts.readLayoutFile(layoutFilePath)).toBe(layoutXmlRequiring('Name'));

        });

        test('a project with no layouts folder, or no sfdx-project.json, reads as none', () => {

            fs.rmSync(layoutsDirectoryPath, { recursive: true, force: true });
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).size).toBe(0);

            fs.rmSync(path.join(workspaceRoot, 'sfdx-project.json'));
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).size).toBe(0);

        });

        test('a field named like a prototype member is kept as a plain name, never read from the prototype', () => {

            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Odd Layout.layout-meta.xml'), layoutXmlRequiring('constructor', 'toString', 'Name'));

            const accountLayouts = RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account');

            expect(Object.getPrototypeOf(accountLayouts)).toBeNull();
            expect(toPlainObject(accountLayouts)).toEqual({ Name: ['Account Layout', 'Odd Layout'], constructor: ['Odd Layout'], toString: ['Odd Layout'] });

        });

        test('a layout file the workspace check refuses, or that fails to read, is skipped, and the others still read', () => {

            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Refused Layout.layout-meta.xml'), layoutXmlRequiring('Rating'));
            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Unreadable Layout.layout-meta.xml'), layoutXmlRequiring('Site'));
            const isContained = SfdxProjectService.isPathContainedInWorkspace.bind(SfdxProjectService);
            jest.spyOn(SfdxProjectService, 'isPathContainedInWorkspace').mockImplementation((candidatePath: string, rootPath: string) =>
                !candidatePath.endsWith('Account-Refused Layout.layout-meta.xml') && isContained(candidatePath, rootPath));
            const openSync = fs.openSync;
            jest.spyOn(fs, 'openSync').mockImplementation(((filePath: fs.PathLike, flags?: fs.OpenMode) => {
                if ( String(filePath).endsWith('Account-Unreadable Layout.layout-meta.xml') ) {
                    throw new Error('EACCES: permission denied');
                }
                return openSync(filePath, flags);
            }) as typeof fs.openSync);

            expect(toPlainObject(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account'))).toEqual({ Name: ['Account Layout'] });

        });

        test('a folder or a layouts folder that cannot be listed reads as none, and a layout with no name is skipped', () => {

            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-.layout-meta.xml'), layoutXmlRequiring('Rating'));
            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account- %20 .layout-meta.xml'), layoutXmlRequiring('Site'));
            fs.writeFileSync(path.join(layoutsDirectoryPath, '-Account Layout.layout-meta.xml'), layoutXmlRequiring('Phone'));
            expect(toPlainObject(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account'))).toEqual({ Name: ['Account Layout'] });

            const readdirSync = fs.readdirSync;
            const readdirSpy = jest.spyOn(fs, 'readdirSync').mockImplementation(((folderPath: fs.PathLike, options?: unknown) => {
                if ( String(folderPath) === layoutsDirectoryPath ) {
                    throw new Error('EACCES: permission denied');
                }
                return readdirSync(folderPath, options as { withFileTypes: true });
            }) as typeof fs.readdirSync);
            expect(RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).size).toBe(0);

            readdirSpy.mockImplementation((() => { throw new Error('EACCES: permission denied'); }) as typeof fs.readdirSync);
            expect(RecipeCockpitPageLayouts.findLayoutsDirectoryPaths(workspaceRoot)).toEqual([]);

        });

        test(`stops reading layouts once a model build has read its byte budget (${PAGE_LAYOUT_MAX_TOTAL_BYTES} by default)`, () => {

            const openSpy = jest.spyOn(fs, 'openSync');
            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-Second Layout.layout-meta.xml'), layoutXmlRequiring('Rating'));

            const accountLayouts = RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account'], 1).get('Account');

            expect(openSpy.mock.calls.filter(openCall => String(openCall[0]).endsWith('.layout-meta.xml'))).toHaveLength(1);
            expect(toPlainObject(accountLayouts)).toEqual({ Name: ['Account Layout'] });

        });

        test('the byte budget counts bytes, not characters, so text of wide characters spends it as fast as it fills the disk', () => {

            const openSpy = jest.spyOn(fs, 'openSync');
            const wideLayoutXml = layoutXmlRequiring('Rating').replace('<layoutSections>', '<layoutSections><label>' + '€'.repeat(100) + '</label>');
            fs.writeFileSync(path.join(layoutsDirectoryPath, 'Account-A Wide Layout.layout-meta.xml'), wideLayoutXml);
            const budgetBetweenCharactersAndBytes = Buffer.byteLength(wideLayoutXml, 'utf8') - 50;

            RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account'], budgetBetweenCharactersAndBytes);

            expect(wideLayoutXml.length).toBeLessThan(budgetBetweenCharactersAndBytes);
            expect(openSpy.mock.calls.filter(openCall => String(openCall[0]).endsWith('.layout-meta.xml'))).toHaveLength(1);

        });

        test(`stops searching for layouts folders after a number of folders (${PAGE_LAYOUT_MAX_FOLDERS_VISITED} by default)`, () => {

            for ( let folderIndex = 0; folderIndex < 20; folderIndex++ ) {
                fs.mkdirSync(path.join(workspaceRoot, 'force-app', 'a-wide', `f${folderIndex}`), { recursive: true });
            }
            const readdirSpy = jest.spyOn(fs, 'readdirSync');

            expect(RecipeCockpitPageLayouts.findLayoutsDirectoryPaths(workspaceRoot, 5)).toEqual([]);
            expect(readdirSpy).toHaveBeenCalledTimes(5);
            expect(RecipeCockpitPageLayouts.findLayoutsDirectoryPaths(workspaceRoot)).toEqual([layoutsDirectoryPath]);

        });

        test(`reads at most ${PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT} layouts of one object, the first by file name`, () => {

            for ( let layoutIndex = 0; layoutIndex <= PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT; layoutIndex++ ) {
                fs.writeFileSync(path.join(layoutsDirectoryPath, `Account-Z${String(layoutIndex).padStart(3, '0')}.layout-meta.xml`), layoutXmlRequiring('Rating'));
            }

            const ratingLayoutNames = RecipeCockpitPageLayouts.readLayoutRequiredFields(workspaceRoot, ['Account']).get('Account').Rating;

            expect(ratingLayoutNames).toHaveLength(PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT - 1);
            expect(ratingLayoutNames).not.toContain(`Z${PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT}`);

        });

    });

});
