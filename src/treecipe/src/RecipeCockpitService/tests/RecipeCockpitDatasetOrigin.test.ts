import * as fs from 'fs';
import * as path from 'path';

import { DATASET_SOURCE_RULES, RecipeCockpitDatasetOrigin } from '../RecipeCockpitDatasetOrigin';

describe('RecipeCockpitDatasetOrigin (#810)', () => {

    it.each([
        [{ isAdapterWritten: true, isFromBranch: true }, 'branchAdapter', 'Branch · Adapter'],
        [{ isAdapterWritten: true, isFromBranch: false }, 'adapter', 'Adapter'],
        [{ isAdapterWritten: false, isFromBranch: true }, 'branch', 'Branch'],
        [{ isAdapterWritten: false, isFromBranch: false }, 'treecipe', 'Treecipe']
    ])('%j is %s, drawn "%s"', (facts, sourceKind, label) => {
        expect(RecipeCockpitDatasetOrigin.findSourceKind(facts)).toBe(sourceKind);
        expect(RecipeCockpitDatasetOrigin.findRule(sourceKind).label).toBe(label);
    });

    it('gives every kind a label and a reason of its own', () => {
        expect(new Set(DATASET_SOURCE_RULES.map(rule => rule.label)).size).toBe(DATASET_SOURCE_RULES.length);
        DATASET_SOURCE_RULES.forEach(rule => expect(rule.reason).toMatch(/\.$/));
    });

    it('draws no label for a kind it does not know', () => {
        expect(RecipeCockpitDatasetOrigin.findRule('__proto__')).toBeUndefined();
        expect(RecipeCockpitDatasetOrigin.findRule(undefined)).toBeUndefined();
    });

    it('says which kinds the Adapter wrote', () => {
        expect(DATASET_SOURCE_RULES.filter(rule => RecipeCockpitDatasetOrigin.isAdapterKind(rule.sourceKind)).map(rule => rule.sourceKind)).toEqual(['branchAdapter', 'adapter']);
    });

    it('imports nothing, so the panel bundle can import it', () => {
        const ruleSource = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitDatasetOrigin.ts'), 'utf-8');
        expect(ruleSource).not.toMatch(/^\s*import\b/m);
    });

});
