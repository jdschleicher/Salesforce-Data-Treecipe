import * as fs from 'fs';

/*
    What a cockpit load read from one file (#802), kept for the next load while the file is
    unchanged: on a 1000-object project the objects wrapper alone is ~110 MB and costs about a
    second to read, parse and normalize, and a reload after "Save as new Treecipe" changed none of it.

    A value is reused only while the file's lstat answers the same size, modification time, change
    time and inode, so a regenerated run, a rule edited in place or a file swapped by a rename is
    read again on the next load. A file that cannot be lstat'ed is never kept: its read runs every
    time and fails as it did. The cache lives as long as the window, so reopening the cockpit is
    fast too; only the last objects wrapper read is held, since one is ~100 MB of memory on such a
    project, while layout and rule entries are a few names each.

    A recipe is different: the cockpit itself rewrites recipes, often to the same size, and a
    filesystem with one- or two-second timestamps would not tell two such writes apart. So a recipe's
    scan is kept against its TEXT (deriveFromText): the file is read every load, which is cheap, and
    only the scan and parse are reused when the text is the same.

    A kept value is SHARED between loads: a caller hands out a copy of anything a load mutates.
    Keys are file paths with no workspace root, so a caller checks a path is inside the workspace
    (SfdxProjectService.isPathContainedInWorkspace) before asking for it, as every caller does.
*/
export type RecipeCockpitLoadCacheKind = 'objectsWrapper' | 'layoutRequiredFields' | 'validationRuleRecordedName' | 'recipeSource';

// HOW MANY FILES OF A KIND ARE HELD AT ONCE; A KIND NOT LISTED HOLDS ONE ENTRY PER FILE THE LOADS READ
const MAX_KEPT_FILES_BY_KIND: Partial<Record<RecipeCockpitLoadCacheKind, number>> = { objectsWrapper: 1, recipeSource: 1000 };

// A VALUE IS KEPT AGAINST THE FILE'S lstat SIGNATURE OR, FOR A RECIPE, ITS WHOLE TEXT
interface IKeptFileValue {
    fileSignature?: string;
    fileText?: string;
    value: unknown;
}

export class RecipeCockpitLoadCache {

    private static keptValuesByKey = new Map<string, IKeptFileValue>();

    static readThroughFile<TValue>(kind: RecipeCockpitLoadCacheKind, filePath: string, readValue: () => TValue): TValue {

        const fileSignature = this.signFile(filePath);
        if ( fileSignature === undefined ) {
            return readValue();
        }

        const cacheKey = `${kind}\n${filePath}`;
        const keptValue = this.keptValuesByKey.get(cacheKey);
        if ( keptValue && keptValue.fileSignature !== undefined && keptValue.fileSignature === fileSignature ) {
            return keptValue.value as TValue;
        }

        const value = readValue();
        // SIGNED AGAIN AFTER THE READ: A FILE WRITTEN WHILE IT WAS READ IS NOT KEPT UNDER EITHER VERSION
        if ( this.signFile(filePath) === fileSignature ) {
            this.makeRoomFor(kind, cacheKey);
            this.keptValuesByKey.set(cacheKey, { fileSignature: fileSignature, value: value });
        } else {
            this.keptValuesByKey.delete(cacheKey);
        }
        return value;

    }

    // WHAT deriveValue MADE FROM THIS FILE'S TEXT LAST TIME, WHEN THE TEXT IS THE SAME; A THROW KEEPS NOTHING
    static deriveFromText<TValue>(kind: RecipeCockpitLoadCacheKind, filePath: string, fileText: string, deriveValue: () => TValue): TValue {

        const cacheKey = `${kind}\n${filePath}`;
        const keptValue = this.keptValuesByKey.get(cacheKey);
        if ( keptValue && keptValue.fileText === fileText ) {
            return keptValue.value as TValue;
        }

        const value = deriveValue();
        this.makeRoomFor(kind, cacheKey);
        this.keptValuesByKey.set(cacheKey, { fileText: fileText, value: value });
        return value;

    }

    // THE OLDEST OF A BOUNDED KIND GO FIRST; A Map ITERATES IN INSERTION ORDER
    private static makeRoomFor(kind: RecipeCockpitLoadCacheKind, cacheKey: string): void {

        const maxKeptFiles = MAX_KEPT_FILES_BY_KIND[kind];
        if ( maxKeptFiles === undefined ) {
            return;
        }

        this.keptValuesByKey.delete(cacheKey);
        const keptKeysOfKind = [...this.keptValuesByKey.keys()].filter(keptKey => keptKey.startsWith(`${kind}\n`));
        keptKeysOfKind.slice(0, Math.max(0, keptKeysOfKind.length - maxKeptFiles + 1)).forEach(keptKey => this.keptValuesByKey.delete(keptKey));

    }

    static signFile(filePath: string): string | undefined {

        try {
            const fileStats = fs.lstatSync(filePath);
            return fileStats.isFile()
                ? [fileStats.size, fileStats.mtimeMs, fileStats.ctimeMs, fileStats.ino].join(':')
                : undefined;
        } catch {
            return undefined;
        }

    }

    static clear(): void {
        this.keptValuesByKey.clear();
    }

}
