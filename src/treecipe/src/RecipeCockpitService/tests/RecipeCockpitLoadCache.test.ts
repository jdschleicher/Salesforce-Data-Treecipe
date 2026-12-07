import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RecipeCockpitLoadCache } from '../RecipeCockpitLoadCache';

describe('RecipeCockpitLoadCache (#802)', () => {

    let folderPath: string;
    let filePath: string;

    beforeEach(() => {
        RecipeCockpitLoadCache.clear();
        folderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-load-cache-'));
        filePath = path.join(folderPath, 'objectsWrapper.json');
        fs.writeFileSync(filePath, 'first');
    });

    afterEach(() => {
        RecipeCockpitLoadCache.clear();
        fs.rmSync(folderPath, { recursive: true, force: true });
    });

    const readThrough = (readValue: () => string) => RecipeCockpitLoadCache.readThroughFile('objectsWrapper', filePath, readValue);

    test('an unchanged file is read once, and the kept value is answered after that', () => {
        const readValue = jest.fn(() => fs.readFileSync(filePath, 'utf8'));
        expect(readThrough(readValue)).toBe('first');
        expect(readThrough(readValue)).toBe('first');
        expect(readValue).toHaveBeenCalledTimes(1);
    });

    test('a file written again is read again, even when its size is the same', () => {
        const readValue = jest.fn(() => fs.readFileSync(filePath, 'utf8'));
        readThrough(readValue);
        fs.writeFileSync(filePath, 'secon');
        fs.utimesSync(filePath, new Date(), new Date(Date.now() + 5000));
        expect(readThrough(readValue)).toBe('secon');
        expect(readValue).toHaveBeenCalledTimes(2);
    });

    test('a file replaced by a rename is read again', () => {
        const readValue = jest.fn(() => fs.readFileSync(filePath, 'utf8'));
        readThrough(readValue);
        const replacementPath = path.join(folderPath, 'replacement.json');
        fs.writeFileSync(replacementPath, 'other');
        const keptStats = fs.statSync(filePath);
        fs.utimesSync(replacementPath, keptStats.atime, keptStats.mtime);
        fs.renameSync(replacementPath, filePath);
        expect(readThrough(readValue)).toBe('other');
    });

    test('a deleted file is never answered from the cache: its read runs and fails as it would', () => {
        readThrough(() => fs.readFileSync(filePath, 'utf8'));
        fs.rmSync(filePath);
        expect(() => readThrough(() => fs.readFileSync(filePath, 'utf8'))).toThrow(/ENOENT/);
    });

    test('a read that throws keeps nothing, so the next load reads again', () => {
        expect(() => readThrough(() => { throw new Error('unreadable'); })).toThrow('unreadable');
        const readValue = jest.fn(() => 'read');
        expect(readThrough(readValue)).toBe('read');
        expect(readValue).toHaveBeenCalledTimes(1);
    });

    test('a link is not signed, so what it points at is read every time', () => {
        const linkPath = path.join(folderPath, 'link.json');
        fs.symlinkSync(filePath, linkPath);
        const readValue = jest.fn(() => 'read');
        RecipeCockpitLoadCache.readThroughFile('objectsWrapper', linkPath, readValue);
        RecipeCockpitLoadCache.readThroughFile('objectsWrapper', linkPath, readValue);
        expect(readValue).toHaveBeenCalledTimes(2);
    });

    test('each kind keeps its own value for the same file', () => {
        RecipeCockpitLoadCache.readThroughFile('objectsWrapper', filePath, () => 'wrapper');
        expect(RecipeCockpitLoadCache.readThroughFile('layoutRequiredFields', filePath, () => 'layout')).toBe('layout');
        expect(RecipeCockpitLoadCache.readThroughFile('objectsWrapper', filePath, () => 'again')).toBe('wrapper');
    });

    test('only the last objects wrapper read is held, while layout entries are kept per file', () => {
        const otherFilePath = path.join(folderPath, 'otherObjectsWrapper.json');
        fs.writeFileSync(otherFilePath, 'other');
        RecipeCockpitLoadCache.readThroughFile('objectsWrapper', filePath, () => 'first wrapper');
        RecipeCockpitLoadCache.readThroughFile('objectsWrapper', otherFilePath, () => 'other wrapper');
        expect(RecipeCockpitLoadCache.readThroughFile('objectsWrapper', otherFilePath, () => 'read again')).toBe('other wrapper');
        expect(RecipeCockpitLoadCache.readThroughFile('objectsWrapper', filePath, () => 'read again')).toBe('read again');

        RecipeCockpitLoadCache.readThroughFile('layoutRequiredFields', filePath, () => 'first layout');
        RecipeCockpitLoadCache.readThroughFile('layoutRequiredFields', otherFilePath, () => 'other layout');
        expect(RecipeCockpitLoadCache.readThroughFile('layoutRequiredFields', filePath, () => 'read again')).toBe('first layout');
    });

    test('a recipe scan is kept against its text: the same text reuses it, any change makes it again, whatever the timestamps say', () => {
        const deriveScan = jest.fn((recipeText: string) => ({ lineCount: recipeText.split('\n').length }));
        const firstScan = RecipeCockpitLoadCache.deriveFromText('recipeSource', filePath, 'count: 5\n', () => deriveScan('count: 5\n'));
        expect(RecipeCockpitLoadCache.deriveFromText('recipeSource', filePath, 'count: 5\n', () => deriveScan('count: 5\n'))).toBe(firstScan);
        // THE SAME SIZE, AND THE FILE IS NEVER TOUCHED: ONLY THE TEXT TELLS THE TWO APART
        RecipeCockpitLoadCache.deriveFromText('recipeSource', filePath, 'count: 6\n', () => deriveScan('count: 6\n'));
        expect(deriveScan).toHaveBeenCalledTimes(2);
    });

    test('a recipe scan that throws keeps nothing', () => {
        expect(() => RecipeCockpitLoadCache.deriveFromText('recipeSource', filePath, 'text', () => { throw new Error('unreadable'); })).toThrow('unreadable');
        expect(RecipeCockpitLoadCache.deriveFromText('recipeSource', filePath, 'text', () => 'scanned')).toBe('scanned');
    });

    test('clear drops every kept value', () => {
        readThrough(() => 'kept');
        RecipeCockpitLoadCache.clear();
        expect(readThrough(() => 'read again')).toBe('read again');
    });

});
