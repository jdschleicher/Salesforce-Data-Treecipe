import { COCKPIT_FIELD_MARKER_CIRCLE, COCKPIT_FIELD_MARKERS, COCKPIT_GLYPH_VIEW_BOX, COCKPIT_GLYPHS, CockpitFieldMarkerKind, CockpitGlyphKind, CockpitGlyphSize } from '../CockpitGlyphs';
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

// A ROW'S MENU OF ACTIONS (#806) OPENS FROM THE SAME OUTLINED COMPACT BUTTON AS AN EDIT, THE COG INSIDE
export function createActionsMenuButton(className: string): HTMLButtonElement {

    const buttonElement = createButton('secondary', 'cockpitActionsMenuButton ' + className, undefined, 'compact');
    buttonElement.appendChild(buildCockpitGlyph('actionsMenu'));
    return buttonElement;

}

/*
    A field row's MARKER (#747): an image, not a button. The span carries the accessible name and
    the pointer's title (the cockpit's words, naming the field and why, set as attributes); the
    circle and letters inside are aria-hidden, so the name is read once.
*/
export function buildCockpitFieldMarker(markerKind: CockpitFieldMarkerKind, title: string): HTMLElement {

    const marker = COCKPIT_FIELD_MARKERS[markerKind];
    const markerElement = document.createElement('span');
    const glyphElement = document.createElementNS(SVG_NAMESPACE, 'svg');
    const circleElement = document.createElementNS(SVG_NAMESPACE, 'path');
    const lettersElement = document.createElementNS(SVG_NAMESPACE, 'text');

    markerElement.className = 'cockpitFieldMarker cockpitFieldMarker-' + markerKind;
    markerElement.setAttribute('role', 'img');
    markerElement.setAttribute('aria-label', title);
    markerElement.setAttribute('title', title);
    glyphElement.setAttribute('viewBox', COCKPIT_GLYPH_VIEW_BOX);
    glyphElement.setAttribute('aria-hidden', 'true');
    glyphElement.setAttribute('focusable', 'false');
    circleElement.setAttribute('class', 'cockpitFieldMarkerCircle');
    circleElement.setAttribute('d', COCKPIT_FIELD_MARKER_CIRCLE);
    lettersElement.setAttribute('class', 'cockpitFieldMarkerLetters');
    lettersElement.setAttribute('x', '12');
    lettersElement.setAttribute('y', '12');
    lettersElement.setAttribute('text-anchor', 'middle');
    lettersElement.setAttribute('dominant-baseline', 'central');
    lettersElement.setAttribute('font-size', String(marker.letterSize));
    lettersElement.textContent = marker.letters;
    glyphElement.appendChild(circleElement);
    glyphElement.appendChild(lettersElement);
    markerElement.appendChild(glyphElement);

    return markerElement;

}
