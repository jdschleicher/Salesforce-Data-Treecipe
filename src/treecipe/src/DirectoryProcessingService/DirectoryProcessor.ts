import { XmlFileProcessor } from '../XMLProcessingService/XmlFileProcessor';
import { ErrorHandlingService } from '../ErrorHandlingService/ErrorHandlingService';
import { RecipeService } from '../RecipeService/RecipeService';
import { ICompoundComponentRecipe } from '../RecipeService/ICompoundComponentRecipe';
import { FakerJSRecipeFakerService } from '../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { FieldInfo } from '../ObjectInfoWrapper/FieldInfo';
import { PersonNameObjects } from '../ObjectInfoWrapper/PersonNameObjects';
import { StandardCompoundAddressFields } from '../ObjectInfoWrapper/StandardCompoundAddressFields';
import { XMLFieldDetail } from '../XMLProcessingService/XMLFieldDetail';
import { ObjectInfoWrapper } from '../ObjectInfoWrapper/ObjectInfoWrapper';
import { ConfigurationService } from '../ConfigurationService/ConfigurationService';
import { RecipeFakerServiceFactory } from '../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { RecordTypeService } from '../RecordTypeService/RecordTypeService';

import * as fs from 'fs';
import * as vscode from 'vscode';
import * as path from 'path';
import { RecordTypeWrapper } from '../ObjectInfoWrapper/RecordTypesWrapper';
import { IRecordTypeBlock, RecordTypeSelection } from '../RecordTypeService/RecordTypeSelection';
import { RelationshipService } from '../RelationshipService/RelationshipService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import { SOQLTemplateService } from '../SOQLTemplateService/SOQLTemplateService';
import { MermaidService } from '../MermaidService/MermaidService';
import { StandardFieldParentReferenceMap } from '../RelationshipService/StandardFieldParentReferenceMap';
import { ReadOnlyFields } from '../ObjectInfoWrapper/ReadOnlyFields';
import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { IValidationRuleAnalysis, IValidationRuleFieldConstraint, IValidationRuleNotApplied, ValidationRuleAnalyzerService, VALIDATION_RULES_DIRECTORY_NAME } from '../ValidationRuleAnalyzerService/ValidationRuleAnalyzerService';
import { ObjectMetadataSnapshot } from './ObjectMetadataSnapshot';

const STANDARD_PARENT_REFERENCE_FIELD_TYPES = ['Lookup', 'MasterDetail', 'Hierarchy'];

export interface IGeneratedRecipeRun {
  runFolderPath: string;
  // ONE PER RELATIONSHIP TREE, IN RecipeFiles ORDER
  recipeFilePaths: string[];
}

/*
    How Generate Treecipe reports its progress, deliberately free of any vscode type -- the same
    two-function shape as IPicklistDependencyGenerationProgress, so the walk is tested for what it
    reports and where it stops without a withProgress double (#216).
*/
export interface IRecipeGenerationProgress {
  report(message: string): void;
  isCancellationRequested(): boolean;
}

// THE TOP-LEVEL DIRECTORIES OF THE CONFIGURED OBJECTS PATH, COUNTED ONCE SO "N OF M" HAS ITS TOTAL BEFORE THE WALK DESCENDS
interface IRecipeGenerationScanCount {
  scanned: number;
  total: number;
}

export class RecipeGenerationCancelledError extends Error {

  constructor() {
    super('Generate Treecipe was cancelled.');
    this.name = 'RecipeGenerationCancelledError';
  }

}

export class DirectoryProcessor {

  private recipeService: RecipeService;
  private relationshipService: RelationshipService;
  private customRelationshipMappings: Record<string, string> | undefined;
  private customCompoundAddressFields: string[] | undefined;
  // THE COMPOUND FIELD EACH EXPANDED PART CAME FROM, SO A RULE ON A PART CAN NAME IT (#697); A WeakMap SO NOTHING IS SERIALIZED
  private compoundFieldApiNameByPart = new WeakMap<FieldInfo, string>();
  // THE SERVICE THAT WRITES EVERY OBJECT'S RECIPE DECIDES WHETHER THE TREE NESTS ITS CHILDREN UNDER friends: (#46)
  private isFakerJSServiceSelected: boolean;
  // THE RECORD TYPES THE USER CHOSE FOR THIS RUN (#193); UNDEFINED WRITES EVERY OBJECT'S DEFAULT, AS BEFORE
  private recordTypeSelection: RecordTypeSelection | undefined;
  // UNDEFINED READS EVERY FILE AGAIN ON EACH WALK, AS GENERATE TREECIPE DOES; ONE CLICK'S RECIPE BUILDS SHARE ONE (#702)
  constructor(private readonly metadataSnapshot?: ObjectMetadataSnapshot) {
    const selectedDataFakerService = RecipeFakerServiceFactory.getFakerImplementationByExtensionConfigSelection();
    this.isFakerJSServiceSelected = selectedDataFakerService instanceof FakerJSRecipeFakerService;
    this.recipeService = new RecipeService(selectedDataFakerService);
    this.relationshipService = new RelationshipService();
  }

  private getCustomRelationshipMappings(): Record<string, string> {

    if (this.customRelationshipMappings !== undefined) {
      return this.customRelationshipMappings;
    }

    try {
      this.customRelationshipMappings = ConfigurationService.getCustomRelationshipMappings();
    } catch {
      this.customRelationshipMappings = {};
    }

    return this.customRelationshipMappings;

  }

  private getCustomCompoundAddressFields(): string[] {

    if (this.customCompoundAddressFields !== undefined) {
      return this.customCompoundAddressFields;
    }

    try {
      this.customCompoundAddressFields = ConfigurationService.getCustomCompoundAddressFields();
    } catch {
      this.customCompoundAddressFields = [];
    }

    return this.customCompoundAddressFields;

  }

  isCompoundAddressField(fieldInfo: FieldInfo, associatedObjectName: string): boolean {

    const compoundAddressFieldType = 'address';
    if ( fieldInfo?.type?.toLowerCase() === compoundAddressFieldType ) {
      return true;
    }

    // A STANDARD ADDRESS IS RETRIEVED WITH NO <type>, SO ITS OBJECT AND NAME ARE THE SIGNAL (#694)
    if ( fieldInfo?.fieldName && StandardCompoundAddressFields.findAddressField(associatedObjectName, fieldInfo.fieldName) ) {
      return true;
    }

    /*
      A compound address field file can carry no <type> tag at all, in which case it has already
      parsed as AUTO_GENERATED and no metadata signal is left to key on -- the configured list is
      the only way such a field can be recognised.

      Keyed by object AND field, like customRelationshipMappings: a field api name repeats across
      objects, so a bare name would make "Legacy_Address__c" on one object silently replace the
      identically named field on every other object with five bogus component lines.
    */
    if ( !fieldInfo?.fieldName || !associatedObjectName ) {
      return false;
    }

    const objectQualifiedFieldKey = `${associatedObjectName}.${fieldInfo.fieldName}`;
    return this.getCustomCompoundAddressFields().includes(objectQualifiedFieldKey);

  }

  /*
    <type>Location</type> is the whole signal, with no configured-list counterpart to the one
    isCompoundAddressField carries: a Geolocation field always declares its type in source metadata,
    so there is no typeless case for config to rescue.
  */
  isCompoundGeolocationField(fieldInfo: FieldInfo): boolean {

    const compoundGeolocationFieldType = 'location';
    return fieldInfo?.type?.toLowerCase() === compoundGeolocationFieldType;

  }

  /*
    A standard Name field file carries no <type>, whether it is writable (Account, Product2) or the
    read-only compound of a person's name, so the object is the only signal (#114).
  */
  isCompoundNameField(fieldInfo: FieldInfo, associatedObjectName: string): boolean {

    return fieldInfo?.fieldName === 'Name'
      && fieldInfo?.type === 'AUTO_GENERATED'
      && PersonNameObjects.includes(associatedObjectName);

  }

  /*
    Why a rule naming a person's Name, or a part the Name expansion wrote, was not applied. Neither
    has a FieldInfo that carries rule constraints, and "not read from the fields folder" would be
    false for both. Undefined for any other field.
  */
  buildCompoundNameRuleNotAppliedReason(objectName: string, fieldReference: string, fieldsInfo: FieldInfo[]): string | undefined {

    if ( !PersonNameObjects.includes(objectName) ) {
      return undefined;
    }

    const fieldKey = fieldReference.toLowerCase();
    if ( fieldKey === 'name' ) {
      return `Name on ${objectName} is a read-only compound of ${RecipeService.compoundNameComponentKeys.join(', ')}, so no Name value is generated`;
    }

    const expandedNamePart = fieldsInfo.find(fieldInfo => fieldInfo.validationRuleConstraints === undefined
      && RecipeService.compoundNameComponentKeys.includes(fieldInfo.fieldName)
      && fieldInfo.fieldName.toLowerCase() === fieldKey);
    return expandedNamePart === undefined
      ? undefined
      : `${expandedNamePart.fieldName} is written as a part of ${objectName}'s compound Name, which validation rules do not change`;

  }

  /*
    Returns one FieldInfo per writable component and NONE for the compound field itself, which is why
    an empty array is a valid result: on an object whose OOTB mappings already name every component
    (Account's BillingStreet/BillingCity/...) the compound field contributes nothing rather than a
    second set of the same recipe lines.

    Address, Geolocation and a person's Name differ only in which component recipes they expand to --
    the two reasons a component is dropped are the same for all three, so the dedupe below stays in
    one place rather than once per compound type.

    A component is dropped for either of two reasons, and both produce the same duplicate key in the
    object recipe if missed: the OOTB mappings already emit it, or the object HAS that component as
    its own field file. The second is why Asset matters -- it is in the OOTB mappings but names no
    address components, so its bare "Address" compound field expands to Street/City/... and collides
    with any Street.field-meta.xml retrieved alongside it.
  */
  buildCompoundComponentFieldInfos(compoundFieldInfo: FieldInfo,
                                    associatedObjectName: string,
                                    salesforceOOTBFakerMappings: Record<string, Record<string, string>>,
                                    alreadyProcessedFieldInfos: FieldInfo[] = []
                                  ): FieldInfo[] {

    const ootbFieldApiNamesForObject = salesforceOOTBFakerMappings?.[associatedObjectName] ?? {};
    const alreadyProcessedFieldApiNames = new Set(alreadyProcessedFieldInfos.map(fieldInfo => fieldInfo?.fieldName));
    const isCompoundName = this.isCompoundNameField(compoundFieldInfo, associatedObjectName);
    let compoundComponentRecipes: ICompoundComponentRecipe[];
    if ( isCompoundName ) {
      compoundComponentRecipes = this.recipeService.buildCompoundNameComponentRecipes();
    } else if ( this.isCompoundGeolocationField(compoundFieldInfo) ) {
      compoundComponentRecipes = this.recipeService.buildCompoundGeolocationComponentRecipes(compoundFieldInfo.fieldName);
    } else {
      compoundComponentRecipes = this.recipeService.buildCompoundAddressComponentRecipes(compoundFieldInfo.fieldName);
    }
    // A TYPELESS Name HAS NO <label> EITHER, SO ITS PARTS ARE LABELLED BY THEIR OWN NAMES
    // A TYPELESS STANDARD ADDRESS HAS NO <label>, SO ITS PARTS TAKE THE LIST'S (#694)
    const compoundFieldLabel = StandardCompoundAddressFields.findAddressField(associatedObjectName, compoundFieldInfo.fieldName)?.fieldLabel
      ?? compoundFieldInfo.fieldLabel;
    const componentLabelPrefix = isCompoundName ? '' : `${compoundFieldLabel} `;

    const compoundPartFieldInfos = compoundComponentRecipes
      .filter((componentRecipe) => !Object.prototype.hasOwnProperty.call(ootbFieldApiNamesForObject, componentRecipe.componentApiName))
      .filter((componentRecipe) => !alreadyProcessedFieldApiNames.has(componentRecipe.componentApiName))
      .map((componentRecipe) => FieldInfo.create(
        associatedObjectName,
        componentRecipe.componentApiName,
        `${componentLabelPrefix}${componentRecipe.componentKey}`,
        'Text',
        null,
        null,
        null,
        componentRecipe.recipeValue
      ));
    compoundPartFieldInfos.forEach(partFieldInfo => this.compoundFieldApiNameByPart.set(partFieldInfo, compoundFieldInfo.fieldName));
    return compoundPartFieldInfos;

  }

  /*
    A standard address whose field file was not retrieved is still on every record the object has,
    so its parts are written anyway (#694). A person account's are not: they need their own file.
  */
  buildUnretrievedStandardAddressFieldInfos(associatedObjectName: string, retrievedCompoundFieldInfos: FieldInfo[]): FieldInfo[] {

    const retrievedCompoundFieldApiNames = new Set(retrievedCompoundFieldInfos.map(fieldInfo => fieldInfo.fieldName));
    return StandardCompoundAddressFields.getAddressFields(associatedObjectName)
      .filter(addressField => !addressField.isWrittenOnlyWithItsFieldFile)
      .filter(addressField => !retrievedCompoundFieldApiNames.has(addressField.fieldApiName))
      .map(addressField => FieldInfo.create(associatedObjectName, addressField.fieldApiName, addressField.fieldLabel, 'Address', null, null, null, null));

  }

  static throwIfCancellationRequested(generationProgress?: IRecipeGenerationProgress): void {

    if ( generationProgress?.isCancellationRequested() ) {
      throw new RecipeGenerationCancelledError();
    }

  }

  /*
    readDirectory lists in the file system's order, which differs between machines and file systems,
    so every folder generation reads is put in name order here, once, with < and never localeCompare:
    the same metadata writes the same recipes everywhere (#592).
  */
  static async readDirectoryInNameOrder(directoryUri: vscode.Uri): Promise<[string, vscode.FileType][]> {

    const directoryEntries = await vscode.workspace.fs.readDirectory(directoryUri);
    // NOT A LISTING: HANDED BACK AS IS, SO EACH CALLER'S OWN EMPTY-LISTING CHECK STILL DECIDES WHAT HAPPENS
    if ( !Array.isArray(directoryEntries) ) {
      return directoryEntries;
    }
    return [...directoryEntries].sort(([firstName], [secondName]) => RecordTypeService.compareByCodeUnit(firstName, secondName));

  }

  async processDirectory(directoryPathUri: vscode.Uri,
                          objectInfoWrapper: ObjectInfoWrapper,
                          generationProgress?: IRecipeGenerationProgress,
                          scanCount?: IRecipeGenerationScanCount): Promise<ObjectInfoWrapper> {

    DirectoryProcessor.throwIfCancellationRequested(generationProgress);

    const isTopLevelOfScan = generationProgress !== undefined && scanCount === undefined;
    const entries = await this.listDirectoryInNameOrder(directoryPathUri);
    if (entries === undefined || entries.length === 0) {
      // base case for recursion -- prevents empty directories causing null reference errors
      vscode.window.showWarningMessage('No entries found in directory: ' + directoryPathUri.fsPath);
      if ( isTopLevelOfScan ) {
        generationProgress.report('Scanning objects (0 of 0)');
      }

    } else {

      /*
        Nothing downstream consumes listViews, webLinks, compactLayouts or any other object child
        type -- only "fields" is read. Record types ARE used, but RecordTypeService navigates to them
        from the fields directory path rather than relying on this walk finding them.

        So once a directory is known to contain "fields" it is an object directory, and descending
        into its other children reads directories that cannot contribute anything. Filtering here
        rather than deny-listing the type names means no maintenance when Salesforce adds another.
      */
      const containsFieldsDirectory = entries.some(
        ([entryName, entryType]) => entryType === vscode.FileType.Directory && entryName === 'fields'
      );

      if ( isTopLevelOfScan ) {
        // A CONFIGURED PATH THAT IS ITSELF AN OBJECT DIRECTORY IS ONE OBJECT, WHATEVER ELSE SITS BESIDE ITS fields
        const total = containsFieldsDirectory
                        ? 1
                        : entries.filter(([, entryType]) => entryType === vscode.FileType.Directory).length;
        scanCount = { scanned: 0, total: total };
        generationProgress.report(`Scanning objects (0 of ${total})`);
      }

      for (const [entryName, entryType] of entries) {

        const fullPath = vscode.Uri.joinPath(directoryPathUri, entryName);
  
        if (entryType === vscode.FileType.Directory) {

          if (containsFieldsDirectory && entryName !== 'fields') {
            continue;
          }

          DirectoryProcessor.throwIfCancellationRequested(generationProgress);
          if ( isTopLevelOfScan ) {
            scanCount.scanned++;
          }
  
          if (entryName === 'fields') {
  
            let parentObjectdirectoryPathUri = directoryPathUri.fsPath;
            let objectName = this.getLastSegmentFromPath(parentObjectdirectoryPathUri);
            if ( !objectInfoWrapper.addKeyToObjectInfoMap(objectName) ) {
              // A DIRECTORY NAME THAT IS NOT AN API NAME IS NOT AN OBJECT -- processAllObjectsAndRelationships WARNS ABOUT IT ONCE THE WALK ENDS (#164)
              continue;
            }

            if ( generationProgress ) {
              generationProgress.report(`Scanning ${DirectoryProcessor.escapeForNotification(objectName)} (${scanCount.scanned} of ${scanCount.total})`);
            }
  
            const recordTypeApiToRecordTypeWrapperMap = await this.readRecordTypes(fullPath);
            const salesforceOOTBFakerMappings:Record<string, Record<string, string>> = this.recipeService.getOOTBExpectedObjectToFakerValueMappings();
            const { writableRecordTypeApiToRecordTypeWrapperMap } = RecipeService.partitionRecordTypesByWritableDeveloperName(recordTypeApiToRecordTypeWrapperMap);
            const objectRecordTypeSelection = RecordTypeSelection.resolveForObject(this.recordTypeSelection, objectName, writableRecordTypeApiToRecordTypeWrapperMap);
            const [firstRecordTypeBlock, ...additionalRecordTypeBlocks] = RecordTypeSelection.buildRecordTypeBlocks(
              objectName,
              objectRecordTypeSelection,
              [RelationshipService.buildSelfLookupIterationNickname(objectName)]
            );

            if (!(objectInfoWrapper.ObjectToObjectInfoMap[objectName].FullRecipe)) {
              /// if initial yaml recipe structure ( - object: Account ) doesn't exist yet for this object, 
              // make it, so processed fields can be added on
              objectInfoWrapper.ObjectToObjectInfoMap[objectName].FullRecipe = this.recipeService.initiateRecipeByObjectName(objectName, recordTypeApiToRecordTypeWrapperMap, salesforceOOTBFakerMappings, firstRecordTypeBlock);
            }

            if (!(objectInfoWrapper.ObjectToObjectInfoMap[objectName].RelationshipDetail)) {

              objectInfoWrapper.ObjectToObjectInfoMap[objectName].RelationshipDetail = this.relationshipService.buildNewRelationshipDetail(objectName);

            }


            // READ FROM THE LISTING THIS DIRECTORY ALREADY HAS, SO VALIDATION RULES COST NO SECOND WALK (#324)
            const validationRuleAnalyses = await this.readValidationRuleAnalyses(directoryPathUri, entries);
            const ruleConstraintsByField = ValidationRuleAnalyzerService.groupConstraintsByFieldReference(validationRuleAnalyses);

            let fieldsInfo: FieldInfo[] = await this.processFieldsDirectory(fullPath, 
                                                                              objectName, 
                                                                              writableRecordTypeApiToRecordTypeWrapperMap,
                                                                              salesforceOOTBFakerMappings,
                                                                              firstRecordTypeBlock.recordTypeApiName,
                                                                              ruleConstraintsByField
                                                                            );
            objectInfoWrapper.ObjectToObjectInfoMap[objectName].Fields = fieldsInfo;

            if ( additionalRecordTypeBlocks.length > 0 ) {
              objectInfoWrapper.ObjectToObjectInfoMap[objectName].AdditionalRecordTypeRecipes = await this.buildAdditionalRecordTypeRecipes(
                objectInfoWrapper.ObjectToObjectInfoMap[objectName].AdditionalRecordTypeRecipes,
                additionalRecordTypeBlocks,
                fullPath,
                objectName,
                recordTypeApiToRecordTypeWrapperMap,
                writableRecordTypeApiToRecordTypeWrapperMap,
                salesforceOOTBFakerMappings,
                ruleConstraintsByField
              );
            }

            fieldsInfo.forEach((fieldDetail) => {
  
              objectInfoWrapper.ObjectToObjectInfoMap[objectName].FullRecipe = this.recipeService.appendFieldRecipeToObjectRecipe(
                objectInfoWrapper.ObjectToObjectInfoMap[objectName].FullRecipe,
                fieldDetail.recipeValue,
                fieldDetail.fieldName
              );

              if (fieldDetail.type === 'Lookup'
                    || fieldDetail.type === 'MasterDetail'
                    || fieldDetail.type === 'Hierarchy') {

                  let parentReferenceApiName = null;
                  if (fieldDetail.referenceTo) {

                    parentReferenceApiName = fieldDetail.referenceTo;

                  } else {

                    const customRelationshipMappings = this.getCustomRelationshipMappings();
                    parentReferenceApiName = this.relationshipService.resolveParentReferenceForField(
                      objectName,
                      fieldDetail.fieldName,
                      customRelationshipMappings
                    );

                  }

                  if ( parentReferenceApiName ) {
                    objectInfoWrapper.ObjectToObjectInfoMap = this.relationshipService.buildBidirectionalChildAndParentRelationshipReferences(fieldDetail, objectInfoWrapper, objectName, parentReferenceApiName);
                  }

              }


            });

            if ( validationRuleAnalyses.length > 0 ) {
              this.recordValidationRulesNotApplied(objectInfoWrapper, objectName, validationRuleAnalyses, ruleConstraintsByField, fieldsInfo, salesforceOOTBFakerMappings);
            }
  
            if ( recordTypeApiToRecordTypeWrapperMap !== undefined && Object.keys(recordTypeApiToRecordTypeWrapperMap).length > 0 ) {
              // if there are keys in the recordTypeMap, add them to the objectsInfoWrapper
              objectInfoWrapper.ObjectToObjectInfoMap[objectName].RecordTypesMap = recordTypeApiToRecordTypeWrapperMap;

            }

          } else {
  
            await this.processDirectory(fullPath, objectInfoWrapper, generationProgress, scanCount);
  
          }
  
        }
  
      }

    }

    return objectInfoWrapper;

  }

  /*
    Every block after the first is the whole object again for ITS record type (#194): the same header
    and fields, each field's value generated for that record type. The fields are read once more per
    block rather than kept, so the FieldInfo list -- what the objects wrapper records, and what
    relationships are built from -- stays the first block's alone.
  */
  async buildAdditionalRecordTypeRecipes(existingRecipes: string[] | undefined,
                                          additionalRecordTypeBlocks: IRecordTypeBlock[],
                                          fieldsDirectoryUri: vscode.Uri,
                                          objectName: string,
                                          recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
                                          writableRecordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
                                          salesforceOOTBFakerMappings: Record<string, Record<string, string>>,
                                          ruleConstraintsByField?: ReadonlyMap<string, IValidationRuleFieldConstraint[]>
                                        ): Promise<string[]> {

    const additionalRecordTypeRecipes: string[] = [];

    for (const [blockIndex, recordTypeBlock] of additionalRecordTypeBlocks.entries()) {

      let blockRecipe = existingRecipes?.[blockIndex]
        ?? this.recipeService.initiateRecipeByObjectName(objectName, recordTypeApiToRecordTypeWrapperMap, salesforceOOTBFakerMappings, recordTypeBlock);
      const blockFieldsInfo = await this.processFieldsDirectory(fieldsDirectoryUri,
                                                                  objectName,
                                                                  writableRecordTypeApiToRecordTypeWrapperMap,
                                                                  salesforceOOTBFakerMappings,
                                                                  recordTypeBlock.recordTypeApiName,
                                                                  ruleConstraintsByField
                                                                );
      blockFieldsInfo.forEach((fieldDetail) => {
        blockRecipe = this.recipeService.appendFieldRecipeToObjectRecipe(blockRecipe, fieldDetail.recipeValue, fieldDetail.fieldName);
      });
      additionalRecordTypeRecipes.push(blockRecipe);

    }

    return additionalRecordTypeRecipes;

  }

  async processFieldsDirectory(
        directoryPathUri: vscode.Uri, 
        associatedObjectName: string,
        recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
        salesforceOOTBFakerMappings: Record<string, Record<string, string>>,
        selectedRecordTypeApiName?: string,
        ruleConstraintsByField?: ReadonlyMap<string, IValidationRuleFieldConstraint[]>
      ): Promise<FieldInfo[]> {

    /* 
      - vscode.workspace.fs.readDirectory returns Tuple of type <FileName, and FileType enum -- click into readDirectory method to see more
      - the variable names are intended to convey and support at-a-glance understanding w/out having to click through
      - for additional details like what brought this detailed breakdown about and performance advantages see chatgpt discussion here: https://chatgpt.com/share/6772ab2f-76c8-800a-a60a-893985a8d264
    */
    const vsCodeDirectoryTuples = await this.listDirectoryInNameOrder(directoryPathUri);

    let fieldInfoDetails: FieldInfo[] = [];
    let compoundFieldInfos: FieldInfo[] = [];
    for (const [fileName, directoryItemTypeEnum] of vsCodeDirectoryTuples) {

      if ( XmlFileProcessor.isSalesforceFieldMetadataFile(fileName, directoryItemTypeEnum) && !this.isInMappingsOfOotbSalesforceFields(fileName, associatedObjectName, salesforceOOTBFakerMappings) ) {

        const fieldUri = vscode.Uri.joinPath(directoryPathUri, fileName);
        const fieldXMLDetail = await this.readFieldXmlDetail(fieldUri, fileName);

        let fieldInfo = this.buildFieldInfoByXMLDetail(fieldXMLDetail,
                                                        associatedObjectName,
                                                        recordTypeApiToRecordTypeWrapperMap,
                                                        selectedRecordTypeApiName,
                                                        ruleConstraintsByField
                                                      );

        if ( this.isCompoundAddressField(fieldInfo, associatedObjectName)
              || this.isCompoundGeolocationField(fieldInfo)
              || this.isCompoundNameField(fieldInfo, associatedObjectName) ) {

          compoundFieldInfos.push(fieldInfo);

        } else {

          fieldInfoDetails.push(fieldInfo);

        }

      }

    }

    compoundFieldInfos.push(...this.buildUnretrievedStandardAddressFieldInfos(associatedObjectName, compoundFieldInfos));

    /*
      Expansion runs AFTER the walk so a component can be checked against every field file the object
      actually has rather than only the ones read so far -- directory order decides whether a
      component's own field file is seen before or after the compound field, and a duplicate recipe
      key is invalid either way.
    */
    compoundFieldInfos.forEach((compoundFieldInfo) => {

      const compoundComponentFieldInfos = this.buildCompoundComponentFieldInfos(compoundFieldInfo,
                                                                                associatedObjectName,
                                                                                salesforceOOTBFakerMappings,
                                                                                fieldInfoDetails
                                                                              );
      fieldInfoDetails.push(...compoundComponentFieldInfos);

    });

    return this.orderControllingFieldsBeforeDependents(fieldInfoDetails);

  }

  /*
    Fields arrive in file name order, so a dependent picklist can sort above its controller
    (DependentPicklist__c before Picklist__c). Both backends evaluate a record's fields top to bottom:
    faker-js then cannot find the controller's value and snowfakery picks a dependent value the
    controller does not allow (#462). Each controller is moved directly above the first dependent it
    controls, through a chain, matched case-insensitively as a formula is; every other field keeps its
    place, so an object with no such dependent is written exactly as before. A cycle lists each field once,
    and the chain is walked in a loop, so its length cannot overflow the stack.
  */
  orderControllingFieldsBeforeDependents(fieldInfoDetails: FieldInfo[]): FieldInfo[] {

    const fieldInfoByLowerCaseName = new Map<string, FieldInfo>();
    const fieldIndexByFieldInfo = new Map<FieldInfo, number>();
    fieldInfoDetails.forEach((fieldInfo, fieldIndex) => {
      fieldIndexByFieldInfo.set(fieldInfo, fieldIndex);
      if ( typeof fieldInfo.fieldName === 'string' && !fieldInfoByLowerCaseName.has(fieldInfo.fieldName.toLowerCase()) ) {
        fieldInfoByLowerCaseName.set(fieldInfo.fieldName.toLowerCase(), fieldInfo);
      }
    });

    const findControllingFieldInfo = (fieldInfo: FieldInfo): FieldInfo | undefined => {
      if ( typeof fieldInfo.controllingField !== 'string' || !fieldInfo.controllingField ) {
        return undefined;
      }
      const controllingFieldInfo = fieldInfoByLowerCaseName.get(fieldInfo.controllingField.toLowerCase());
      return controllingFieldInfo === fieldInfo ? undefined : controllingFieldInfo;
    };

    const hasDependentAboveController = fieldInfoDetails.some((fieldInfo, fieldIndex) => {
      const controllingFieldInfo = findControllingFieldInfo(fieldInfo);
      return controllingFieldInfo !== undefined && fieldIndexByFieldInfo.get(controllingFieldInfo) > fieldIndex;
    });
    if ( !hasDependentAboveController ) {
      return fieldInfoDetails;
    }

    const orderedFieldInfos: FieldInfo[] = [];
    const placedFieldInfos = new Set<FieldInfo>();
    fieldInfoDetails.forEach((fieldInfo) => {
      const unplacedChain: FieldInfo[] = [];
      const chainFieldInfos = new Set<FieldInfo>();
      let chainFieldInfo: FieldInfo | undefined = fieldInfo;
      while ( chainFieldInfo !== undefined && !placedFieldInfos.has(chainFieldInfo) && !chainFieldInfos.has(chainFieldInfo) ) {
        unplacedChain.push(chainFieldInfo);
        chainFieldInfos.add(chainFieldInfo);
        chainFieldInfo = findControllingFieldInfo(chainFieldInfo);
      }
      for ( let chainIndex = unplacedChain.length - 1; chainIndex >= 0; chainIndex-- ) {
        placedFieldInfos.add(unplacedChain[chainIndex]);
        orderedFieldInfos.push(unplacedChain[chainIndex]);
      }
    });

    return orderedFieldInfos;

  }

  async buildFieldInfoByXMLContent(xmlContent: string, 
                                    associatedObjectName: string,
                                    recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
                                    xmlFieldFileName: string,
                                    selectedRecordTypeApiName?: string,
                                    ruleConstraintsByField?: ReadonlyMap<string, IValidationRuleFieldConstraint[]>
                                  ):Promise<FieldInfo> {

    const fieldXMLDetail = await DirectoryProcessor.parseFieldXmlContent(xmlContent, xmlFieldFileName);
    return this.buildFieldInfoByXMLDetail(fieldXMLDetail, associatedObjectName, recordTypeApiToRecordTypeWrapperMap, selectedRecordTypeApiName, ruleConstraintsByField);

  }

  static async parseFieldXmlContent(xmlContent: string, xmlFieldFileName: string): Promise<XMLFieldDetail> {

    try {
      return await XmlFileProcessor.processXmlFieldContent(xmlContent, xmlFieldFileName);
    } catch (fieldXmlError) {
      ErrorHandlingService.createGenerateRecipeErrorCaptureFile(fieldXmlError, XmlFileProcessor.processXmlFieldContentCommandName);
      throw fieldXmlError;
    }

  }

  // A FIELD FILE READ AND PARSED, ONCE PER CLICK WHEN THE WALK HAS A SNAPSHOT (#702)
  async readFieldXmlDetail(fieldUri: vscode.Uri, xmlFieldFileName: string): Promise<XMLFieldDetail> {

    const readAndParse = async () => DirectoryProcessor.parseFieldXmlContent(
      Buffer.from(await vscode.workspace.fs.readFile(fieldUri)).toString('utf8'),
      xmlFieldFileName
    );
    return this.metadataSnapshot ? this.metadataSnapshot.readFieldXmlDetail(fieldUri.fsPath, readAndParse) : readAndParse();

  }

  private listDirectoryInNameOrder(directoryUri: vscode.Uri): Promise<[string, vscode.FileType][]> {

    const read = () => DirectoryProcessor.readDirectoryInNameOrder(directoryUri);
    return this.metadataSnapshot ? this.metadataSnapshot.readDirectoryEntries(directoryUri.fsPath, read) : read();

  }

  private readRecordTypes(fieldsDirectoryUri: vscode.Uri): Promise<Record<string, RecordTypeWrapper>> {

    const read = () => RecordTypeService.getRecordTypeToApiFieldToRecordTypeWrapper(fieldsDirectoryUri.path);
    return this.metadataSnapshot ? this.metadataSnapshot.readRecordTypes(fieldsDirectoryUri.path, read) : read();

  }

  buildFieldInfoByXMLDetail(fieldXMLDetail: XMLFieldDetail,
                            associatedObjectName: string,
                            recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>,
                            selectedRecordTypeApiName?: string,
                            ruleConstraintsByField?: ReadonlyMap<string, IValidationRuleFieldConstraint[]>
                          ): FieldInfo {

    this.applyStandardFieldParentReference(fieldXMLDetail, associatedObjectName);
    this.applyStandardReadOnlyField(fieldXMLDetail, associatedObjectName);
    const unconstrainedRecipeValue = this.getRecipeValueByFieldXMLDetail(fieldXMLDetail, recordTypeApiToRecordTypeWrapperMap, selectedRecordTypeApiName);
    const fieldRuleConstraints = typeof fieldXMLDetail.apiName === 'string'
      ? ruleConstraintsByField?.get(fieldXMLDetail.apiName.toLowerCase())
      : undefined;
    // A RULE CANNOT SHAPE A VALUE SALESFORCE CALCULATES, SO A READ-ONLY FIELD KEEPS ITS MARKER (#685)
    const validationRuleFieldRecipe = fieldRuleConstraints?.length > 0 && !fieldXMLDetail.readOnlyReason
      ? this.recipeService.applyValidationRules(fieldXMLDetail, unconstrainedRecipeValue, fieldRuleConstraints, recordTypeApiToRecordTypeWrapperMap, selectedRecordTypeApiName)
      : undefined;
    const recipeValue = validationRuleFieldRecipe?.recipeValue ?? unconstrainedRecipeValue;

    let fieldInfo = FieldInfo.create(
      associatedObjectName,
      fieldXMLDetail.apiName,
      fieldXMLDetail.fieldLabel,
      fieldXMLDetail.fieldType,
      fieldXMLDetail.picklistValues,
      fieldXMLDetail.controllingField,
      fieldXMLDetail.referenceTo,
      recipeValue
    );  

    FieldInfo.applyFieldSize(fieldInfo, fieldXMLDetail);

    if ( fieldXMLDetail.readOnlyReason ) {
      fieldInfo.readOnlyReason = fieldXMLDetail.readOnlyReason;
    }
    if ( fieldXMLDetail.formula !== undefined ) {
      fieldInfo.formula = fieldXMLDetail.formula;
    }

    // ONLY "field" IS RECORDED (#745): THE RECIPE COCKPIT ADDS "standard" FROM StandardRequiredFields FOR ANY ROW
    if ( fieldXMLDetail.isRequiredByFieldXml ) {
      fieldInfo.requiredBy = 'field';
    }

    if ( validationRuleFieldRecipe ) {
      fieldInfo.validationRuleConstraints = validationRuleFieldRecipe.validationRuleConstraints;
      fieldInfo.unconstrainedRecipeValue = unconstrainedRecipeValue;
    }
  
    return fieldInfo;

  }

  // A STANDARD FIELD SALESFORCE SETS ITSELF (Opportunity.ExpectedRevenue, #685) SAYS NOTHING IN ITS XML, SO ReadOnlyFields NAMES IT
  applyStandardReadOnlyField(fieldXMLDetail: XMLFieldDetail, associatedObjectName: string): void {

    if ( !fieldXMLDetail.readOnlyReason && ReadOnlyFields.isStandardReadOnlyField(associatedObjectName, fieldXMLDetail.apiName) ) {
      fieldXMLDetail.readOnlyReason = 'set by Salesforce';
    }

  }

  /*
    A well-known standard lookup or hierarchy field (Account.ParentId) has no <referenceTo> in source
    format, so its parent comes from StandardFieldParentReferenceMap (#400). An explicit <referenceTo>
    always wins, and so does a custom relationship mapping, which the relationship step reads for a
    field left without one. A CUSTOM Hierarchy field the map cannot name takes User, the only parent
    Salesforce allows it (#763); a standard one the map does not name keeps no parent, as before.

    A mapped HIERARCHY field is the exception: its recipe value is decided by referenceTo alone (a
    Lookup is always the REFERENCE ID TODO, a Hierarchy only with a parent), so the mapping's parent
    is set here, as the relationship step would resolve it. Otherwise it would get a relationship and
    a self-lookup iteration while still written as "FieldType Not Handled", which nothing wires.
  */
  applyStandardFieldParentReference(fieldXMLDetail: XMLFieldDetail, associatedObjectName: string): void {

    if ( fieldXMLDetail.referenceTo
          || !STANDARD_PARENT_REFERENCE_FIELD_TYPES.includes(fieldXMLDetail.fieldType)
          || typeof fieldXMLDetail.apiName !== 'string' ) {
      return;
    }

    const objectFieldKey = `${associatedObjectName}.${fieldXMLDetail.apiName}`;
    const customRelationshipMappings = this.getCustomRelationshipMappings();
    const customParentObjectApiName = Object.prototype.hasOwnProperty.call(customRelationshipMappings, objectFieldKey)
      ? customRelationshipMappings[objectFieldKey]
      : undefined;
    if ( typeof customParentObjectApiName === 'string' && customParentObjectApiName ) {
      if ( fieldXMLDetail.fieldType === 'Hierarchy' ) {
        const mappedParentObjectApiName = this.relationshipService.resolveParentReferenceForField(associatedObjectName, fieldXMLDetail.apiName, customRelationshipMappings);
        if ( SalesforceApiName.isApiName(mappedParentObjectApiName) ) {
          fieldXMLDetail.referenceTo = mappedParentObjectApiName;
        }
      }
      return;
    }

    const parentObjectApiName = StandardFieldParentReferenceMap.resolveParentObjectApiName(associatedObjectName, fieldXMLDetail.apiName)
      ?? StandardFieldParentReferenceMap.resolveCustomHierarchyParentObjectApiName(fieldXMLDetail.fieldType, fieldXMLDetail.apiName);
    if ( SalesforceApiName.isApiName(parentObjectApiName) ) {
      fieldXMLDetail.referenceTo = parentObjectApiName;
    }

  }

  /*
    The object's active validation rules, in file-name order (with "<", so the recipe does not depend
    on the order the file system lists them), or none when the object directory has no
    validationRules folder. A file that cannot be read is a rule that was not applied.
  */
  async readValidationRuleAnalyses(objectDirectoryUri: vscode.Uri, objectDirectoryEntries: [string, vscode.FileType][]): Promise<IValidationRuleAnalysis[]> {

    const read = () => this.analyzeValidationRuleFiles(objectDirectoryUri, objectDirectoryEntries);
    return this.metadataSnapshot ? this.metadataSnapshot.readValidationRuleAnalyses(objectDirectoryUri.fsPath, read) : read();

  }

  private async analyzeValidationRuleFiles(objectDirectoryUri: vscode.Uri, objectDirectoryEntries: [string, vscode.FileType][]): Promise<IValidationRuleAnalysis[]> {

    const hasValidationRulesDirectory = objectDirectoryEntries.some(
      ([entryName, entryType]) => entryType === vscode.FileType.Directory && entryName === VALIDATION_RULES_DIRECTORY_NAME
    );
    if ( !hasValidationRulesDirectory ) {
      return [];
    }

    const validationRulesDirectoryUri = vscode.Uri.joinPath(objectDirectoryUri, VALIDATION_RULES_DIRECTORY_NAME);
    const ruleFileNames = ( await DirectoryProcessor.readDirectoryInNameOrder(validationRulesDirectoryUri) ?? [] )
      .filter(([fileName, entryType]) => entryType === vscode.FileType.File && ValidationRuleAnalyzerService.isValidationRuleFileName(fileName))
      .map(([fileName]) => fileName);

    const analyses: IValidationRuleAnalysis[] = [];
    for ( const ruleFileName of ruleFileNames ) {
      let ruleXmlContent: string;
      try {
        ruleXmlContent = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(validationRulesDirectoryUri, ruleFileName))).toString('utf8');
      } catch {
        analyses.push({ ruleName: ruleFileName, notAppliedReason: 'the file could not be read' });
        continue;
      }
      const analysis = await ValidationRuleAnalyzerService.analyzeValidationRuleXml(ruleXmlContent, ruleFileName);
      if ( analysis ) {
        analyses.push(analysis);
      }
    }
    return analyses;

  }

  // A RULE ON A FIELD SALESFORCE CALCULATES (#685) IS NOT APPLIED BECAUSE THE FIELD IS READ ONLY, NOT BECAUSE IT IS MISSING
  buildReadOnlyFieldRuleNotAppliedReason(fieldReference: string, fieldsInfo: FieldInfo[]): string | undefined {

    const fieldKey = fieldReference.toLowerCase();
    const readOnlyFieldInfo = fieldsInfo.find(candidate => candidate.readOnlyReason !== undefined && candidate.fieldName?.toLowerCase() === fieldKey);

    return readOnlyFieldInfo
      ? `${readOnlyFieldInfo.fieldName} is read only (${readOnlyFieldInfo.readOnlyReason}): Salesforce sets its value, so a rule cannot shape it and the insert never sends it`
      : undefined;

  }

  /*
    A part an Address or Geolocation expansion wrote has no FieldInfo carrying rule constraints, so
    "not read from the fields folder" would be false for it, as for a Name part (#697).
  */
  buildCompoundPartRuleNotAppliedReason(objectName: string, fieldReference: string, fieldsInfo: FieldInfo[]): string | undefined {

    const fieldKey = fieldReference.toLowerCase();
    const expandedPart = fieldsInfo.find(fieldInfo => fieldInfo.fieldName?.toLowerCase() === fieldKey && this.compoundFieldApiNameByPart.has(fieldInfo));
    return expandedPart === undefined
      ? undefined
      : `${expandedPart.fieldName} is written as a part of ${objectName}'s compound ${this.compoundFieldApiNameByPart.get(expandedPart)}, which validation rules do not change`;

  }

  /*
    Every rule that was not applied is one TODO line at the end of the object's first block, in rule
    file order, so the recipe says what generation did not do. A rule naming no field the walk read
    -- or matching no shape -- is recorded on the object; the rest are on their field's FieldInfo.
  */
  recordValidationRulesNotApplied(objectInfoWrapper: ObjectInfoWrapper,
                                    objectName: string,
                                    validationRuleAnalyses: IValidationRuleAnalysis[],
                                    ruleConstraintsByField: ReadonlyMap<string, IValidationRuleFieldConstraint[]>,
                                    fieldsInfo: FieldInfo[],
                                    salesforceOOTBFakerMappings: Record<string, Record<string, string>>): void {

    const objectInfo = objectInfoWrapper.ObjectToObjectInfoMap[objectName];
    const ootbFieldApiNames = Object.keys(salesforceOOTBFakerMappings?.[objectName] ?? {});
    const objectNotApplied: IValidationRuleNotApplied[] = [];
    const notAppliedTodos: string[] = [];

    validationRuleAnalyses.forEach(analysis => {

      if ( analysis.constraint === undefined ) {
        const reason = analysis.notAppliedReason ?? 'it was not applied';
        objectNotApplied.push({ ruleName: analysis.ruleName, reason: reason });
        notAppliedTodos.push(this.recipeService.buildValidationRuleNotAppliedTodo(analysis.ruleName, reason));
        return;
      }

      const fieldKey = analysis.constraint.fieldReference.toLowerCase();
      const fieldInfo = fieldsInfo.find(candidate => candidate.validationRuleConstraints !== undefined && candidate.fieldName?.toLowerCase() === fieldKey);
      if ( fieldInfo === undefined ) {
        const reason = this.buildReadOnlyFieldRuleNotAppliedReason(analysis.constraint.fieldReference, fieldsInfo)
          ?? this.buildCompoundNameRuleNotAppliedReason(objectName, analysis.constraint.fieldReference, fieldsInfo)
          ?? this.buildCompoundPartRuleNotAppliedReason(objectName, analysis.constraint.fieldReference, fieldsInfo)
          ?? RecipeService.buildMissingFieldReason(analysis.constraint.fieldReference, ootbFieldApiNames);
        objectNotApplied.push({ ruleName: analysis.ruleName, reason: reason });
        notAppliedTodos.push(this.recipeService.buildValidationRuleNotAppliedTodo(analysis.ruleName, reason));
        return;
      }

      const ruleRecord = fieldInfo.validationRuleConstraints[( ruleConstraintsByField.get(fieldKey) ?? [] ).indexOf(analysis.constraint)];
      if ( ruleRecord && !ruleRecord.applied ) {
        notAppliedTodos.push(this.recipeService.buildValidationRuleNotAppliedTodo(analysis.ruleName, `${fieldInfo.fieldName}: ${ruleRecord.reason}`));
      }

    });

    if ( objectNotApplied.length > 0 ) {
      objectInfo.ValidationRulesNotApplied = objectNotApplied;
    }
    notAppliedTodos.forEach(notAppliedTodo => {
      objectInfo.FullRecipe += `\n${this.recipeService.generateTabs(1)}${notAppliedTodo}`;
    });

  }

  getLastSegmentFromPath(filePath: string): string {
    return path.basename(filePath);
  }

  getRecipeValueByFieldXMLDetail(fieldXMLDetail: XMLFieldDetail, recordTypeApiToRecordTypeWrapperMap: Record<string, RecordTypeWrapper>, selectedRecordTypeApiName?: string): string {
    let recipeValue = null;
    // A STANDARD FIELD FILE OFTEN HAS NO <type>; ONE ReadOnlyFields NAMES IS STILL WRITTEN READ ONLY (#685)
    if ( fieldXMLDetail.fieldType === 'AUTO_GENERATED' && !fieldXMLDetail.readOnlyReason ) {

      recipeValue = this.recipeService.getRecipeValueWithMissingXMLDetailByFieldApiName();

    } else {

      recipeValue = this.recipeService.getRecipeFakeValueByXMLFieldDetail(fieldXMLDetail, recordTypeApiToRecordTypeWrapperMap, selectedRecordTypeApiName);
    
    }
    
    return recipeValue;
  
  }

  isInMappingsOfOotbSalesforceFields(fileName: string, associatedObjectName: string, salesforceOOTBFakerMappings: Record<string, Record<string, string>>):boolean {

    // IF FILE NAME INCLUDES OOTB SALESFORCE FIELD ALREADY IN OOTB MAPPINGS WE DO NOT WANT TO PROCESS IT AS ANOTHER FIELD FOR THE RECIPE
    const expectedFieldFileNameExtension = '.field-meta.xml';
    const trimmedFileNameToCaptureOOTBFieldApiName = fileName.replace(expectedFieldFileNameExtension, '');
    const parsedSalesforceFieldFileNameInOOTBMappings:boolean = ( (associatedObjectName in salesforceOOTBFakerMappings) && salesforceOOTBFakerMappings[associatedObjectName].hasOwnProperty(trimmedFileNameToCaptureOOTBFieldApiName) );
    return parsedSalesforceFieldFileNameInOOTBMappings;

  }

  // A treeFolderName BUILDS THAT TREE'S RECIPE ALONE (#702); THE OBJECTS AND RELATIONSHIP TREES ARE ALL BUILT EITHER WAY
  async processAllObjectsAndRelationships(directoryPathUri: vscode.Uri,
                                            generationProgress?: IRecipeGenerationProgress,
                                            recordTypeSelection?: RecordTypeSelection,
                                            treeFolderName?: string): Promise<ObjectInfoWrapper> {
    
    const objectInfoWrapper = new ObjectInfoWrapper(); 
    this.recordTypeSelection = recordTypeSelection;

    generationProgress?.report('Scanning objects…');
    await this.processDirectory(directoryPathUri, objectInfoWrapper, generationProgress);

    DirectoryProcessor.throwIfCancellationRequested(generationProgress);
    this.warnOfSkippedObjectApiNames(objectInfoWrapper);

    generationProgress?.report('Building relationship trees…');
    objectInfoWrapper.RelationshipTrees = this.relationshipService.buildRelationshipTrees(objectInfoWrapper);

    // ONLY faker-js RECIPES NEST CHILDREN UNDER friends: AND WIRE THEIR LOOKUPS (#46) -- A SNOWFAKERY RECIPE IS WRITTEN FLAT, AS BEFORE
    const recipeFiles = this.relationshipService.generateSeparateRecipeFiles(
      objectInfoWrapper,
      this.isFakerJSServiceSelected,
      this.recordTypeSelection?.isChildTreeCopiedPerRecordTypeBlock === true,
      treeFolderName
    );
    
    objectInfoWrapper.RecipeFiles = recipeFiles;

    DirectoryProcessor.throwIfCancellationRequested(generationProgress);
    return objectInfoWrapper;

  }

  static readonly maximumSkippedObjectApiNamesInWarning = 20;

  static escapeForNotification(name: string): string {

    return RecipeYamlScalar.escapeForNotification(name);

  }

  warnOfSkippedObjectApiNames(objectInfoWrapper: ObjectInfoWrapper): void {

    const skippedObjectApiNames = objectInfoWrapper.SkippedObjectApiNames ?? [];
    if ( skippedObjectApiNames.length === 0 ) {
      return;
    }

    const maximumNames = DirectoryProcessor.maximumSkippedObjectApiNamesInWarning;
    const quotedObjectApiNames = skippedObjectApiNames
      .slice(0, maximumNames)
      .map(skippedObjectApiName => `"${DirectoryProcessor.escapeForNotification(skippedObjectApiName)}"`)
      .join(', ');
    const unlistedNamesNote = skippedObjectApiNames.length > maximumNames
      ? ` and ${skippedObjectApiNames.length - maximumNames} more`
      : '';
    vscode.window.showWarningMessage(`Treecipe skipped ${skippedObjectApiNames.length} object name(s) that are not valid Salesforce api names (letters, digits and underscores, starting with a letter): ${quotedObjectApiNames}${unlistedNamesNote}. No recipe is written for an object directory with such a name, and no relationship is recorded for a referenceTo or relationship mapping naming one; rename it and regenerate.`);

  }

  /*
      Every write is awaited, so the run is on disk when the promise resolves and a failed write
      rejects it -- a throw inside an fs.writeFile callback reached nothing, and the command
      reported success over a missing file. The caller reports the run once; nothing here notifies.
  */
  async createRecipeFilesInSubdirectory(objectsInfoWrapper: ObjectInfoWrapper,
                                          workspaceRoot: string): Promise<IGeneratedRecipeRun> {

      // ensure dedicated directory for generated recipes exists
      const generatedRecipesFolderName = ConfigurationService.getGeneratedRecipesDefaultFolderName();
      const expectedGeneratedRecipesFolderPath = `${workspaceRoot}/treecipe/${generatedRecipesFolderName}`;
      if (!fs.existsSync(expectedGeneratedRecipesFolderPath)) {
          fs.mkdirSync(expectedGeneratedRecipesFolderPath);
      }

      const isoDateTimestamp = VSCodeWorkspaceService.getNowIsoDateTimestamp();
      let timestampedRecipeGenerationFolder = '';
      const isFakerJSServiceSelected = ( ConfigurationService.getSelectedDataFakerServiceConfig() === 'faker-js' 
                                            ? true
                                            : false );

      // THE BELOW CONDITIONAL ADJUSTS HOW RECIPE FILE GETS GENERATED TO INCLUDE A SPECIAL FAKERJS INDICATOR OF THE SELECTED FAKER SERVICE IS 'faker-js' 
      // WITH THIS INDICATOR IN THE RECIPE FILE NAME, THIS WILL PREVENT A FAKER-JS TRYING TO BE PROCESSED
      // WHEN THE SELECTED FAKER SERVICE IS CONFIGURED FOR 'snowfakery'
      let recipePrefix = '';
      if (isFakerJSServiceSelected) {

          recipePrefix = 'recipe-fakerjs';

      } else {

          recipePrefix = `recipe`;

      }

      timestampedRecipeGenerationFolder = `${expectedGeneratedRecipesFolderPath}/${recipePrefix}-${isoDateTimestamp}`;
      fs.mkdirSync(timestampedRecipeGenerationFolder);

      const recipeFilePaths: string[] = [];
      const pendingFileWrites: Promise<void>[] = [];

      const recipeFilesToCreate = objectsInfoWrapper.RecipeFiles;
      for ( const recipeFile of recipeFilesToCreate ) {

          const treecipeTopToBottomLevelName = RelationshipService.buildRecipeTreeFolderName(recipeFile.objects);

          const recipeFileName = `${recipePrefix}--${treecipeTopToBottomLevelName}-${isoDateTimestamp}.yml`;

          const treecipeTopToBottomFolder = `${timestampedRecipeGenerationFolder}/${treecipeTopToBottomLevelName}`;
          fs.mkdirSync(treecipeTopToBottomFolder);

          const outputFilePath = `${treecipeTopToBottomFolder}/${recipeFileName}`;
          recipeFilePaths.push(outputFilePath);
          pendingFileWrites.push(DirectoryProcessor.writeGeneratedFile(outputFilePath, recipeFile.content, 'an error occurred when parsing objects directory and generating a recipe yaml file.'));

          const soqlTemplateFileName = `soql-sosl-templates--${treecipeTopToBottomLevelName}-${isoDateTimestamp}.md`;
          const soqlTemplateFilePath = `${treecipeTopToBottomFolder}/${soqlTemplateFileName}`;
          const soqlTemplateContent = SOQLTemplateService.generateSOQLTemplateMarkdownForTree(objectsInfoWrapper, recipeFile.objects, isoDateTimestamp);
          pendingFileWrites.push(DirectoryProcessor.writeGeneratedFile(soqlTemplateFilePath, soqlTemplateContent, `an error occurred when attempting to create the "${soqlTemplateFileName}" file.`));

          const mermaidErdFileName = `mermaid-erd--${treecipeTopToBottomLevelName}-${isoDateTimestamp}.md`;
          const mermaidErdFilePath = `${treecipeTopToBottomFolder}/${mermaidErdFileName}`;
          const mermaidErdContent = MermaidService.generateMermaidMarkdownForTree(objectsInfoWrapper, recipeFile.objects, isoDateTimestamp);
          pendingFileWrites.push(DirectoryProcessor.writeGeneratedFile(mermaidErdFilePath, mermaidErdContent, `an error occurred when attempting to create the "${mermaidErdFileName}" file.`));

      }

      const objectsInfoWrapperFileName = `treecipeObjectsWrapper-${isoDateTimestamp}.json`;
      const filePathOfOjectsInfoWrapperJson = `${timestampedRecipeGenerationFolder}/${objectsInfoWrapperFileName}`;
      const objectsInfoWrapperJson = JSON.stringify(objectsInfoWrapper, null, 2);
      pendingFileWrites.push(DirectoryProcessor.writeGeneratedFile(filePathOfOjectsInfoWrapperJson, objectsInfoWrapperJson, `an error occurred when attempting to create the "${objectsInfoWrapperFileName}" file.`));

      // SETTLED BEFORE A FAILURE IS RAISED: Promise.all REJECTS ON THE FIRST ONE WHILE THE REST ARE STILL WRITING, AND THE COCKPIT'S Generate Treecipe RELOADS THE RUN AS SOON AS THE COMMAND SETTLES
      const settledFileWrites = await Promise.allSettled(pendingFileWrites);
      const failedFileWrite = settledFileWrites.find((settledFileWrite): settledFileWrite is PromiseRejectedResult => settledFileWrite.status === 'rejected');
      if ( failedFileWrite ) {
          throw failedFileWrite.reason;
      }

      return {
          runFolderPath: timestampedRecipeGenerationFolder,
          recipeFilePaths: recipeFilePaths
      };

  }

  private static async writeGeneratedFile(filePath: string, content: string, failureMessage: string): Promise<void> {

      try {
          await fs.promises.writeFile(filePath, content);
      } catch (writeError) {
          // A NODE fs ERROR NAMES THE ABSOLUTE PATH, AND THE WORKSPACE ROOT'S FOLDER NAME IS NOT AN API NAME -- THE MESSAGE IS SHOWN IN A NOTIFICATION
          const writeErrorDetail = writeError instanceof Error ? writeError.message : String(writeError);
          throw new Error(`${failureMessage} ${DirectoryProcessor.escapeForNotification(writeErrorDetail)}`);
      }

  }

}





