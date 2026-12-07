import { buildCockpitFieldMarker } from '../../../../CockpitKit/panel/CockpitGlyphPanel';
import { createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import { readFieldMarkers } from './FieldRowMarkers';
import type { IMarkedField } from './FieldRowMarkers';

/*
    The right end of a field row's header (#747): the field's markers, then "Test faker value", then
    ↗ yml, the same on the Treecipe tab and in the Adapter's Generate new records (#748). On the
    Branches tab a field count follows the markers (#769). null for a row with none of them, which
    draws no group.
*/
export function buildFieldRowTrailing(field: IMarkedField, fakerValueButtonElement: HTMLButtonElement | null, sourceLinkElement: HTMLElement | null,
                                      fieldCountElement: HTMLElement | null = null): HTMLElement | null {

    const trailingElement = createElement('span', 'treeFieldTrailing');
    readFieldMarkers(field).forEach(function (fieldMarker) {
        trailingElement.appendChild(buildCockpitFieldMarker(fieldMarker.markerKind, fieldMarker.title));
    });
    if (fieldCountElement) { trailingElement.appendChild(fieldCountElement); }
    if (fakerValueButtonElement) { trailingElement.appendChild(fakerValueButtonElement); }
    if (sourceLinkElement) { trailingElement.appendChild(sourceLinkElement); }

    return trailingElement.children.length > 0 ? trailingElement : null;

}

