import * as fs from 'fs';
import * as path from 'path';

import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';

/*
    The fields a page layout makes required (#746), read from the project's layout files when the
    Recipe Cockpit builds its model, never at Generate Treecipe: recipes and the objects wrapper
    stay as they were, and a layout edit shows on the next load.

    Source format keeps every layout of an object as "<Object>-<Layout Name>.layout-meta.xml" in a
    "layouts" folder of a package directory. A field is required by a layout when its layout item
    says <behavior>Required</behavior>; a field required on any one layout counts, since which
    layout a profile or record type sees is not resolved. Only the objects asked for are read, every
    file is size-capped and checked to be inside the workspace, no link is followed, and a file that
    cannot be read or is not one whole layout is skipped. Layout names are file names, URL-decoded as source format
    writes them, and are only ever written as text. It imports no vscode.
*/
export const PAGE_LAYOUTS_DIRECTORY_NAME = 'layouts';
export const PAGE_LAYOUT_FILE_SUFFIX = '.layout-meta.xml';
// A layouts FOLDER SITS AT <package>/main/default/layouts; THE SEARCH STOPS WELL BELOW ANY REAL PROJECT'S NESTING
export const PAGE_LAYOUT_FOLDER_SEARCH_DEPTH = 6;
// A LARGE ORG'S LAYOUT FILE IS A FEW HUNDRED KB; A FILE PAST THIS IS NOT ONE SALESFORCE WROTE
export const PAGE_LAYOUT_MAX_FILE_BYTES = 1024 * 1024;
export const PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT = 200;
export const PAGE_LAYOUT_MAX_NAME_LENGTH = 255;

// ONE WHOLE <Layout> DOCUMENT, OPTIONALLY AFTER THE XML DECLARATION: A TRUNCATED FILE OR ANOTHER METADATA TYPE IS NOT ONE
const PAGE_LAYOUT_DOCUMENT_PATTERN = /^\s*(?:<\?xml[^>]*\?>\s*)?<Layout(?:\s[^>]*)?>[\s\S]*<\/Layout>\s*$/;
// A layoutItems BLOCK CANNOT HOLD ANOTHER, SO THE SHORTEST MATCH IS THE WHOLE ITEM
const PAGE_LAYOUT_ITEM_PATTERN = /<layoutItems>([\s\S]*?)<\/layoutItems>/g;
const PAGE_LAYOUT_ITEM_BEHAVIOR_PATTERN = /<behavior>\s*([^<]*?)\s*<\/behavior>/;
const PAGE_LAYOUT_ITEM_FIELD_PATTERN = /<field>\s*([^<]*?)\s*<\/field>/;

// FIELD API NAME -> THE NAMES OF THE LAYOUTS THAT REQUIRE IT, SORTED WITH "<"; NO PROTOTYPE, SINCE THE KEYS COME FROM WORKSPACE FILES
export type LayoutNamesByFieldApiName = Record<string, string[]>;

interface ILayoutFile {
    layoutName: string;
    filePath: string;
}

export class RecipeCockpitPageLayouts {

    /*
        For each object asked for, the fields its layouts require. An object with no layout file, or
        none that requires a field, has no entry, so a project without layouts gives an empty map.
    */
    static readLayoutRequiredFields(workspaceRoot: string, objectApiNames: readonly string[]): Map<string, LayoutNamesByFieldApiName> {

        const requiredFieldsByObject = new Map<string, LayoutNamesByFieldApiName>();
        const wantedObjectApiNames = new Set(objectApiNames.filter(objectApiName => SalesforceApiName.isApiName(objectApiName)));

        if ( !workspaceRoot || wantedObjectApiNames.size === 0 ) {
            return requiredFieldsByObject;
        }

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const layoutFilesByObject = this.listLayoutFiles(this.findLayoutsDirectoryPaths(workspaceRoot), wantedObjectApiNames);

        layoutFilesByObject.forEach((layoutFiles, objectApiName) => {

            const layoutNamesByFieldApiName: LayoutNamesByFieldApiName = Object.create(null);

            layoutFiles.slice(0, PAGE_LAYOUT_MAX_LAYOUTS_PER_OBJECT).forEach(layoutFile => {
                if ( !SfdxProjectService.isPathContainedInWorkspace(path.resolve(layoutFile.filePath), resolvedWorkspaceRoot) ) {
                    return;
                }
                const layoutXml = this.readLayoutFile(layoutFile.filePath);
                const requiredFieldApiNames = layoutXml === undefined ? undefined : this.readRequiredFieldApiNames(layoutXml);
                ( requiredFieldApiNames ?? [] ).forEach(fieldApiName => {
                    const layoutNames = Object.prototype.hasOwnProperty.call(layoutNamesByFieldApiName, fieldApiName) ? layoutNamesByFieldApiName[fieldApiName] : [];
                    if ( !layoutNames.includes(layoutFile.layoutName) ) {
                        layoutNames.push(layoutFile.layoutName);
                    }
                    layoutNamesByFieldApiName[fieldApiName] = layoutNames;
                });
            });

            const fieldApiNames = Object.keys(layoutNamesByFieldApiName);
            fieldApiNames.forEach(fieldApiName => layoutNamesByFieldApiName[fieldApiName].sort(this.compareNames));
            if ( fieldApiNames.length > 0 ) {
                requiredFieldsByObject.set(objectApiName, layoutNamesByFieldApiName);
            }

        });

        return requiredFieldsByObject;

    }

    /*
        Every "layouts" folder under the project's package directories, in package order and then
        name order (with "<"). A folder is never entered through a link: a Dirent of a link is not
        a directory. A layouts folder's own children are not searched.
    */
    static findLayoutsDirectoryPaths(workspaceRoot: string): string[] {

        const layoutsDirectoryPaths: string[] = [];

        const walk = (folderPath: string, depth: number) => {

            let folderEntries: fs.Dirent[];
            try {
                folderEntries = fs.readdirSync(folderPath, { withFileTypes: true });
            } catch {
                return;
            }

            folderEntries
                .filter(folderEntry => folderEntry.isDirectory() && !folderEntry.name.startsWith('.') && folderEntry.name !== 'node_modules')
                .map(folderEntry => folderEntry.name)
                .sort(this.compareNames)
                .forEach(childName => {
                    const childPath = path.join(folderPath, childName);
                    if ( childName === PAGE_LAYOUTS_DIRECTORY_NAME ) {
                        if ( !layoutsDirectoryPaths.includes(childPath) ) {
                            layoutsDirectoryPaths.push(childPath);
                        }
                    } else if ( depth < PAGE_LAYOUT_FOLDER_SEARCH_DEPTH ) {
                        walk(childPath, depth + 1);
                    }
                });

        };

        SfdxProjectService.resolvePackageDirectoryPaths(workspaceRoot).packageDirectoryPaths.forEach(packageDirectoryPath => walk(packageDirectoryPath, 0));

        return layoutsDirectoryPaths;

    }

    // DETERMINISTIC ON EVERY MACHINE: "<", NEVER localeCompare
    static compareNames(first: string, second: string): number {
        return first < second ? -1 : ( first > second ? 1 : 0 );
    }

    // EACH WANTED OBJECT'S LAYOUT FILES, BY FILE NAME (WITH "<"); A FILE IS NAMED "<Object>-<Layout Name>.layout-meta.xml", AND AN API NAME HAS NO "-"
    static listLayoutFiles(layoutsDirectoryPaths: readonly string[], wantedObjectApiNames: ReadonlySet<string>): Map<string, ILayoutFile[]> {

        const layoutFilesByObject = new Map<string, ILayoutFile[]>();

        layoutsDirectoryPaths.forEach(layoutsDirectoryPath => {

            let layoutFileNames: string[];
            try {
                layoutFileNames = fs.readdirSync(layoutsDirectoryPath, { withFileTypes: true })
                    .filter(layoutEntry => layoutEntry.isFile() && layoutEntry.name.endsWith(PAGE_LAYOUT_FILE_SUFFIX))
                    .map(layoutEntry => layoutEntry.name)
                    .sort(this.compareNames);
            } catch {
                return;
            }

            layoutFileNames.forEach(layoutFileName => {
                const separatorIndex = layoutFileName.indexOf('-');
                const objectApiName = separatorIndex > 0 ? layoutFileName.slice(0, separatorIndex) : '';
                if ( !wantedObjectApiNames.has(objectApiName) ) {
                    return;
                }
                const layoutName = this.readLayoutName(layoutFileName.slice(separatorIndex + 1, -PAGE_LAYOUT_FILE_SUFFIX.length));
                if ( !layoutName ) {
                    return;
                }
                const layoutFiles = layoutFilesByObject.get(objectApiName) ?? [];
                layoutFiles.push({ layoutName: layoutName, filePath: path.join(layoutsDirectoryPath, layoutFileName) });
                layoutFilesByObject.set(objectApiName, layoutFiles);
            });

        });

        return layoutFilesByObject;

    }

    // SOURCE FORMAT URL-ENCODES A LAYOUT NAME'S "(" AS %28 AND THE LIKE; A NAME THAT DOES NOT DECODE IS KEPT AS WRITTEN
    static readLayoutName(encodedLayoutName: string): string {

        let layoutName = encodedLayoutName;
        try {
            layoutName = decodeURIComponent(encodedLayoutName);
        } catch {
            layoutName = encodedLayoutName;
        }
        return layoutName.trim().slice(0, PAGE_LAYOUT_MAX_NAME_LENGTH);

    }

    // A REGULAR FILE NO LARGER THAN THE CAP, NEVER A LINK; undefined FOR ANYTHING ELSE
    static readLayoutFile(layoutFilePath: string): string | undefined {

        try {
            const layoutFileStats = fs.lstatSync(layoutFilePath);
            if ( !layoutFileStats.isFile() || layoutFileStats.size > PAGE_LAYOUT_MAX_FILE_BYTES ) {
                return undefined;
            }
            return fs.readFileSync(layoutFilePath, 'utf8');
        } catch {
            return undefined;
        }

    }

    /*
        The fields of one layout file whose item says <behavior>Required</behavior>, each an api
        name; undefined when the text is not one whole <Layout> document. Layout files are written
        by Salesforce, and only a layoutItems block's behavior and field are read, so they are
        found by a scan rather than an XML parse: xml2js took about 25 ms for a 47 KB layout, a
        second a load for 50 objects of four layouts each (measured in DESIGN.md).
    */
    static readRequiredFieldApiNames(layoutXml: string): string[] | undefined {

        if ( !PAGE_LAYOUT_DOCUMENT_PATTERN.test(layoutXml) ) {
            return undefined;
        }

        const requiredFieldApiNames: string[] = [];
        for ( const layoutItemMatch of layoutXml.matchAll(PAGE_LAYOUT_ITEM_PATTERN) ) {
            const behavior = PAGE_LAYOUT_ITEM_BEHAVIOR_PATTERN.exec(layoutItemMatch[1])?.[1];
            const fieldApiName = PAGE_LAYOUT_ITEM_FIELD_PATTERN.exec(layoutItemMatch[1])?.[1];
            if ( behavior === 'Required' && SalesforceApiName.isApiName(fieldApiName) && !requiredFieldApiNames.includes(fieldApiName) ) {
                requiredFieldApiNames.push(fieldApiName);
            }
        }

        return requiredFieldApiNames;

    }

}
