/*
    The icons every Treecipe cockpit draws for an ACTION (#738), so one action looks the same
    wherever it is: the pencil edits or types a value, the faker sample die shows a value a faker
    expression makes, the cog opens a row's menu of actions (#806). Each is one or more paths in a 24-unit box, drawn by the kit's
    buildCockpitGlyph and coloured only by panel/CockpitGlyphs.css from the palette. Imports
    nothing, so a cockpit's panel bundle reads it. The rules for using them are DESIGN.md's Icons.
*/
export type CockpitGlyphKind = 'pencil' | 'fakerSample' | 'actionsMenu';
export type CockpitGlyphSize = 'default' | 'large';

export interface ICockpitGlyphPath {
    // THE CLASS CockpitGlyphs.css COLOURS THE PATH BY
    className: string;
    d: string;
}

export interface ICockpitGlyph {
    // WHAT A BUTTON WITH THIS ICON DOES, AND SO THE ONLY BUTTONS THAT MAY DRAW IT
    action: string;
    paths: readonly ICockpitGlyphPath[];
}

export const COCKPIT_GLYPH_VIEW_BOX = '0 0 24 24';

// A CIRCLE OF RADIUS r AT (x, y) AS A PATH, SO A GLYPH IS PATHS ONLY
const dot = (x: number, y: number, r: number): string =>
    `M${x - r} ${y} A${r} ${r} 0 1 0 ${x + r} ${y} A${r} ${r} 0 1 0 ${x - r} ${y} Z`;

export const COCKPIT_GLYPHS: Readonly<Record<CockpitGlyphKind, ICockpitGlyph>> = Object.freeze({
    pencil: Object.freeze({
        action: 'Edit or type a value: a count, a name, a field\'s faker expression or fixed value, a loaded record\'s cell, a row to update',
        paths: Object.freeze([
            { className: 'cockpitGlyphStroke', d: 'M4 20 L5 15 L15.5 4.5 L19.5 8.5 L9 19 Z M13.5 6.5 L17.5 10.5' }
        ])
    }),
    fakerSample: Object.freeze({
        action: 'Show a value a faker expression makes: one example, or new values for loaded records',
        paths: Object.freeze([
            { className: 'cockpitGlyphDie', d: 'M5.5 2.5 H18.5 A3 3 0 0 1 21.5 5.5 V18.5 A3 3 0 0 1 18.5 21.5 H5.5 A3 3 0 0 1 2.5 18.5 V5.5 A3 3 0 0 1 5.5 2.5 Z' },
            { className: 'cockpitGlyphPip', d: [dot(6.5, 6.5, 1.4), dot(17.5, 6.5, 1.4), dot(6.5, 17.5, 1.4), dot(17.5, 17.5, 1.4)].join(' ') },
            { className: 'cockpitGlyphPlay', d: 'M9.5 7.5 L17 12 L9.5 16.5 Z' }
        ])
    }),
    // AN EIGHT-TOOTH COG ROUND (12, 12): TEETH OUT TO 9.6, ROOTS AT 7.2, A HUB OF RADIUS 3
    actionsMenu: Object.freeze({
        action: 'Open a row\'s menu of actions: an object row\'s metadata actions',
        paths: Object.freeze([
            { className: 'cockpitGlyphStroke', d: 'M9.89 5.11 L10.5 2.52 L13.5 2.52 L14.11 5.11 L15.38 5.64 L17.64 4.23 L19.77 6.36 L18.36 8.62 L18.89 9.89 L21.48 10.5 L21.48 13.5 L18.89 14.11 L18.36 15.38 L19.77 17.64 L17.64 19.77 L15.38 18.36 L14.11 18.89 L13.5 21.48 L10.5 21.48 L9.89 18.89 L8.62 18.36 L6.36 19.77 L4.23 17.64 L5.64 15.38 L5.11 14.11 L2.52 13.5 L2.52 10.5 L5.11 9.89 L5.64 8.62 L4.23 6.36 L6.36 4.23 L8.62 5.64 Z ' + dot(12, 12, 3) }
        ])
    })
});

// THE PENCIL'S SIZE ON A ROW'S BUTTON, AND ON A TREE CARD'S RENAME WHERE IT SITS BESIDE THE CARD'S TITLE
export const COCKPIT_GLYPH_SIZES: Readonly<Record<CockpitGlyphSize, string>> = Object.freeze({
    default: '1.1em',
    large: '1.4em'
});

/*
    The MARKERS a field row carries (#747): what a field IS, never an action, so a marker is never
    drawn on a button. Each is a circle with one or two capital letters in the same 24-unit box,
    drawn by the kit's buildCockpitFieldMarker and coloured only by panel/CockpitGlyphs.css. The
    solid and the outlined R tell "required by the field's own XML" from "required some other way"
    (by Salesforce, or by a page layout once #746 reads them); the title says which.
*/
export type CockpitFieldMarkerKind = 'requiredByField' | 'requiredOtherwise' | 'validationRule' | 'formula';

export interface ICockpitFieldMarker {
    // WHAT A FIELD CARRYING THIS MARKER IS
    meaning: string;
    letters: string;
    // IN 24-UNIT BOX UNITS: TWO LETTERS ARE SET SMALLER SO THEY STAY INSIDE THE CIRCLE
    letterSize: number;
}

export const COCKPIT_FIELD_MARKER_CIRCLE = dot(12, 12, 10.5);

export const COCKPIT_FIELD_MARKERS: Readonly<Record<CockpitFieldMarkerKind, ICockpitFieldMarker>> = Object.freeze({
    requiredByField: Object.freeze({ meaning: 'Required by the field\'s own definition: <required>true</required>, or a master-detail field', letters: 'R', letterSize: 14 }),
    requiredOtherwise: Object.freeze({ meaning: 'Required, but not by the field\'s own definition: by Salesforce for a standard field, or by a page layout', letters: 'R', letterSize: 14 }),
    validationRule: Object.freeze({ meaning: 'Named by an active validation rule, applied to the recipe or not', letters: 'VR', letterSize: 10 }),
    formula: Object.freeze({ meaning: 'A formula field: Salesforce calculates it, so it is read only', letters: 'F', letterSize: 14 })
});
