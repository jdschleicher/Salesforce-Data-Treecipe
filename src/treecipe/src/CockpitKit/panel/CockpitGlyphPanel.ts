import { COCKPIT_GLYPH_VIEW_BOX, COCKPIT_GLYPHS, CockpitGlyphKind, CockpitGlyphSize } from '../CockpitGlyphs';
import { createButton, SVG_NAMESPACE } from './CockpitPanelElements';

/*
    The ONE way a cockpit panel draws an action's icon (#738), node by node with createElementNS.
    The icon is decoration: the button around it carries the aria-label and title that say what it
    does, since it has no visible text.
*/
export function buildCockpitGlyph(glyphKind: CockpitGlyphKind, glyphSize: CockpitGlyphSize = 'default'): SVGSVGElement {

    const glyphElement = document.createElementNS(SVG_NAMESPACE, 'svg');

    glyphElement.setAttribute('class', 'cockpitGlyph cockpitGlyph-' + glyphKind + (glyphSize === 'large' ? ' cockpitGlyph-large' : ''));
    glyphElement.setAttribute('viewBox', COCKPIT_GLYPH_VIEW_BOX);
    glyphElement.setAttribute('aria-hidden', 'true');
    glyphElement.setAttribute('focusable', 'false');
    COCKPIT_GLYPHS[glyphKind].paths.forEach(function (glyphPath) {
        const pathElement = document.createElementNS(SVG_NAMESPACE, 'path');
        pathElement.setAttribute('class', glyphPath.className);
        pathElement.setAttribute('d', glyphPath.d);
        glyphElement.appendChild(pathElement);
    });

    return glyphElement;

}

// EVERY EDIT IS THE RECORD COUNT'S BUTTON (#738): OUTLINED, COMPACT, THE PENCIL INSIDE; ITS CLASS ONLY PLACES IT
export function createPencilButton(className: string, glyphSize: CockpitGlyphSize = 'default'): HTMLButtonElement {

    const buttonElement = createButton('secondary', 'cockpitPencilButton ' + className, undefined, 'compact');
    buttonElement.appendChild(buildCockpitGlyph('pencil', glyphSize));
    return buttonElement;

}

// A FAKER SAMPLE SITS BESIDE AN EXPRESSION OR IN A CELL, SO IT IS BORDERLESS UNTIL HOVERED
export function createFakerSampleButton(className: string): HTMLButtonElement {

    const buttonElement = createButton('icon', 'cockpitFakerSampleButton ' + className);
    buttonElement.appendChild(buildCockpitGlyph('fakerSample'));
    return buttonElement;

}
