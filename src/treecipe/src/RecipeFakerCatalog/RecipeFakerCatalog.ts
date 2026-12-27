/*
    The faker functions the Recipe Cockpit's "Faker?" list offers for a field (#734). Each entry is one
    fixed expression written for BOTH backends, the Salesforce <type> values it can fill, and the
    words in a field's api name or label it suits. An entry is here only if both backends have it;
    tests/RecipeFakerCatalog.test.ts runs every faker-js expression and renders every snowfakery one.

    Imports nothing, so the panel bundles it. It holds no value from a workspace: the panel posts an
    entry's id, and the host finds the expression here.
*/

export type RecipeFakerBackend = 'faker-js' | 'snowfakery';

export interface IRecipeFakerCatalogEntry {
    entryId: string;
    label: string;
    category: string;
    expressions: Readonly<Record<RecipeFakerBackend, string>>;
    fieldTypes: readonly string[];
    // ONE WORD, OR WORDS THAT FOLLOW EACH OTHER IN A FIELD'S NAME ("account number")
    keywords: readonly string[];
    // A GOOD FIRST CHOICE FOR ITS <type>, LISTED FIRST AND MARKED "Recommended" (#859)
    isRecommended: boolean;
}

export interface IRecipeFakerCatalogField {
    fieldType: string;
    fieldApiName: string;
    fieldLabel?: string;
}

export interface IRecipeFakerCatalogRanking {
    suggestedEntries: IRecipeFakerCatalogEntry[];
    otherEntries: IRecipeFakerCatalogEntry[];
}

const SHORT_TEXT_TYPES = ['Text', 'TextArea', 'LongTextArea'];
const LONG_TEXT_TYPES = ['TextArea', 'LongTextArea', 'Html'];
const ANY_TEXT_TYPES = ['Text', 'TextArea', 'LongTextArea', 'Html'];

// SNOWFAKERY'S DateTime FORMAT, AS SnowfakeryRecipeFakerService WRITES IT
const SNOWFAKERY_DATETIME_FORMAT = '.strftime("%Y-%m-%dT%H:%M:%S.000+0000")';

// faker-js: THE FIRST INSTANT OF THIS MONTH AND THIS YEAR TO THE LAST, IN UTC AS toISOString WRITES THEM; "- 1" IS THE MILLISECOND BEFORE THE NEXT ONE STARTS
const FAKER_JS_THIS_MONTH = '{ from: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)), to: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1) - 1) }';
const FAKER_JS_THIS_YEAR = '{ from: new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)), to: new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 1) - 1) }';
// faker-js: TODAY ON THIS COMPUTER'S CLOCK, AS snowfakery's 'today' IS; toISOString ALONE GIVES THE UTC DATE, WHICH IS TOMORROW IN AN AMERICAN EVENING
const FAKER_JS_LOCAL_TODAY = "faker.helpers.arrayElement([new Date(Date.now() - new Date().getTimezoneOffset() * 60000)]).toISOString().split('T')[0]";

/*
    A date written as text, for a Text field that holds one. Never listed for a Date or DateTime
    field: Salesforce takes only YYYY-MM-DD and ISO 8601 there, which every Date and DateTime entry writes.
*/
const DATE_AS_TEXT_KEYWORDS = ['date', 'dated', 'day'];

// THE DATE AND DATE AND TIME ENTRIES TO REACH FOR FIRST: TODAY, A NEAR FUTURE AND A PAST RANGE (#859)
const RECOMMENDED_ENTRY_IDS = ['date.today', 'date.next90Days', 'date.past', 'datetime.now', 'datetime.past'];



// A CUSTOM GEOLOCATION FIELD'S COMPONENTS ARE TYPED Text BUT TAKE ONLY A NUMBER IN RANGE, WHICH NO ENTRY GIVES
const GEOLOCATION_COMPONENT_SUFFIXES = ['__Latitude__s', '__Longitude__s'];

export class RecipeFakerCatalog {

    private static defineEntry(entryId: string, label: string, category: string, fakerJsBody: string, snowfakeryBody: string, fieldTypes: string[], keywords: string[]): IRecipeFakerCatalogEntry {
        return Object.freeze({
            entryId: entryId,
            label: label,
            category: category,
            expressions: Object.freeze({ 'faker-js': '${{' + fakerJsBody + '}}', snowfakery: '${{' + snowfakeryBody + '}}' }),
            fieldTypes: Object.freeze(fieldTypes.slice()),
            keywords: Object.freeze(keywords.slice()),
            isRecommended: RECOMMENDED_ENTRY_IDS.includes(entryId)
        });
    }

    static readonly entries: readonly IRecipeFakerCatalogEntry[] = Object.freeze([

        RecipeFakerCatalog.defineEntry('person.firstName', 'First name', 'Person', 'faker.person.firstName()', 'fake.first_name', SHORT_TEXT_TYPES, ['first', 'firstname', 'given', 'forename', 'nickname']),
        RecipeFakerCatalog.defineEntry('person.lastName', 'Last name', 'Person', 'faker.person.lastName()', 'fake.last_name', SHORT_TEXT_TYPES, ['last', 'lastname', 'surname', 'family']),
        RecipeFakerCatalog.defineEntry('person.middleName', 'Middle name', 'Person', 'faker.person.middleName()', 'fake.first_name', SHORT_TEXT_TYPES, ['middle', 'middlename', 'middle name']),
        RecipeFakerCatalog.defineEntry('person.fullName', 'Full name', 'Person', 'faker.person.fullName()', 'fake.name', SHORT_TEXT_TYPES, ['name', 'fullname', 'contact', 'person', 'owner', 'manager', 'representative', 'rep', 'assignee', 'author', 'signer']),
        RecipeFakerCatalog.defineEntry('person.jobTitle', 'Job title', 'Person', 'faker.person.jobTitle()', 'fake.job', SHORT_TEXT_TYPES, ['title', 'job', 'position', 'role', 'occupation', 'designation']),
        RecipeFakerCatalog.defineEntry('person.prefix', 'Name prefix (Mr., Dr.)', 'Person', 'faker.person.prefix()', 'fake.prefix', SHORT_TEXT_TYPES, ['salutation', 'prefix', 'honorific']),
        RecipeFakerCatalog.defineEntry('person.suffix', 'Name suffix (Jr., III)', 'Person', 'faker.person.suffix()', 'fake.suffix', SHORT_TEXT_TYPES, ['suffix']),

        RecipeFakerCatalog.defineEntry('company.name', 'Company name', 'Company', 'faker.company.name()', 'fake.company', SHORT_TEXT_TYPES, ['company', 'account', 'account name', 'company name', 'organization', 'organisation', 'employer', 'business', 'vendor', 'supplier', 'customer', 'firm', 'partner', 'competitor', 'brand']),
        RecipeFakerCatalog.defineEntry('company.catchPhrase', 'Catch phrase', 'Company', 'faker.company.catchPhrase()', 'fake.catch_phrase', SHORT_TEXT_TYPES, ['slogan', 'tagline', 'catchphrase', 'motto', 'pitch']),
        RecipeFakerCatalog.defineEntry('company.buzzPhrase', 'Buzz phrase', 'Company', 'faker.company.buzzPhrase()', 'fake.bs', SHORT_TEXT_TYPES, ['initiative', 'strategy', 'objective', 'goal', 'mission', 'campaign']),

        RecipeFakerCatalog.defineEntry('location.streetAddress', 'Street address', 'Location', 'faker.location.streetAddress()', 'fake.street_address', SHORT_TEXT_TYPES, ['street', 'address', 'line1', 'address1']),
        RecipeFakerCatalog.defineEntry('location.street', 'Street name', 'Location', 'faker.location.street()', 'fake.street_name', SHORT_TEXT_TYPES, ['street', 'street name', 'road']),
        RecipeFakerCatalog.defineEntry('location.buildingNumber', 'Building number', 'Location', 'faker.location.buildingNumber()', 'fake.building_number', SHORT_TEXT_TYPES, ['building', 'house number', 'street number']),
        RecipeFakerCatalog.defineEntry('location.secondaryAddress', 'Suite or apartment', 'Location', 'faker.location.secondaryAddress()', 'fake.secondary_address', SHORT_TEXT_TYPES, ['suite', 'apartment', 'apt', 'unit', 'floor', 'line2', 'address2']),
        RecipeFakerCatalog.defineEntry('location.city', 'City', 'Location', 'faker.location.city()', 'fake.city', SHORT_TEXT_TYPES, ['city', 'town', 'municipality', 'locality']),
        RecipeFakerCatalog.defineEntry('location.state', 'State', 'Location', 'faker.location.state()', 'fake.state', SHORT_TEXT_TYPES, ['state', 'province', 'region', 'territory']),
        RecipeFakerCatalog.defineEntry('location.stateAbbr', 'State code (OH)', 'Location', 'faker.location.state({ abbreviated: true })', 'fake.state_abbr', SHORT_TEXT_TYPES, ['state code', 'statecode', 'state abbr', 'abbreviation']),
        RecipeFakerCatalog.defineEntry('location.zipCode', 'Zip code', 'Location', 'faker.location.zipCode()', 'fake.zipcode', SHORT_TEXT_TYPES, ['zip', 'zipcode', 'postal', 'postcode']),
        RecipeFakerCatalog.defineEntry('location.country', 'Country', 'Location', 'faker.location.country()', 'fake.country', SHORT_TEXT_TYPES, ['country', 'nation', 'nationality']),
        RecipeFakerCatalog.defineEntry('location.countryCode', 'Country code (US)', 'Location', 'faker.location.countryCode()', 'fake.country_code', SHORT_TEXT_TYPES, ['country code', 'countrycode', 'iso']),
        RecipeFakerCatalog.defineEntry('location.countryCode.alpha3', 'Country code, 3 letters (BRA)', 'Location', "faker.location.countryCode('alpha-3')", "fake.country_code(representation='alpha-3')", SHORT_TEXT_TYPES, ['alpha3', 'alpha 3', 'iso3', 'country iso3', 'country code alpha 3']),
        RecipeFakerCatalog.defineEntry('location.timeZone', 'Time zone', 'Location', 'faker.location.timeZone()', 'fake.timezone', SHORT_TEXT_TYPES, ['timezone', 'tz', 'zone']),
        RecipeFakerCatalog.defineEntry('location.language', 'Language', 'Location', 'faker.location.language().name', 'fake.language_name', SHORT_TEXT_TYPES, ['language', 'lang', 'locale', 'tongue']),
        RecipeFakerCatalog.defineEntry('location.postalAddress', 'Full mailing address, on several lines', 'Location', 'faker.location.postalAddress()', 'fake.address', ['TextArea', 'LongTextArea'], ['address', 'mailing address', 'postal address', 'shipping address', 'billing address', 'full address']),

        RecipeFakerCatalog.defineEntry('internet.email', 'Email address', 'Internet', 'faker.internet.email()', 'fake.email', ['Email', ...SHORT_TEXT_TYPES], ['email', 'mail', 'e mail']),
        RecipeFakerCatalog.defineEntry('internet.exampleEmail', 'Example email (example.com)', 'Internet', 'faker.internet.exampleEmail()', 'fake.safe_email', ['Email', ...SHORT_TEXT_TYPES], ['test', 'sample', 'example', 'safe']),
        RecipeFakerCatalog.defineEntry('internet.url', 'Website URL', 'Internet', 'faker.internet.url()', 'fake.url', ['Url', ...SHORT_TEXT_TYPES], ['website', 'url', 'site', 'web', 'homepage', 'link', 'webpage']),
        RecipeFakerCatalog.defineEntry('internet.domainName', 'Domain name', 'Internet', 'faker.internet.domainName()', 'fake.domain_name', ['Url', ...SHORT_TEXT_TYPES], ['domain', 'host', 'hostname']),
        RecipeFakerCatalog.defineEntry('image.url', 'Image URL', 'Internet', 'faker.image.url()', 'fake.image_url', ['Url', ...SHORT_TEXT_TYPES], ['image', 'photo', 'picture', 'avatar', 'logo', 'thumbnail', 'icon']),
        RecipeFakerCatalog.defineEntry('internet.username', 'User name', 'Internet', 'faker.internet.username()', 'fake.user_name', SHORT_TEXT_TYPES, ['username', 'user', 'login', 'handle', 'alias', 'screen']),
        RecipeFakerCatalog.defineEntry('internet.ipv4', 'IPv4 address', 'Internet', 'faker.internet.ipv4()', 'fake.ipv4', SHORT_TEXT_TYPES, ['ip', 'ipv4', 'ipaddress']),
        RecipeFakerCatalog.defineEntry('internet.ipv6', 'IPv6 address', 'Internet', 'faker.internet.ipv6()', 'fake.ipv6', SHORT_TEXT_TYPES, ['ipv6']),
        RecipeFakerCatalog.defineEntry('internet.mac', 'MAC address', 'Internet', 'faker.internet.mac()', 'fake.mac_address', SHORT_TEXT_TYPES, ['mac', 'device', 'hardware']),
        RecipeFakerCatalog.defineEntry('internet.userAgent', 'Browser user agent', 'Internet', 'faker.internet.userAgent()', 'fake.user_agent', SHORT_TEXT_TYPES, ['useragent', 'user agent', 'browser', 'agent']),
        RecipeFakerCatalog.defineEntry('internet.port', 'Network port', 'Internet', 'faker.internet.port()', 'fake.port_number', ['Number', ...SHORT_TEXT_TYPES], ['port']),
        RecipeFakerCatalog.defineEntry('color.rgb', 'Colour hex code (#a1b2c3)', 'Colour', 'faker.color.rgb()', 'fake.hex_color', SHORT_TEXT_TYPES, ['color', 'colour', 'hex']),
        RecipeFakerCatalog.defineEntry('color.human', 'Colour name', 'Colour', 'faker.color.human()', 'fake.color_name', SHORT_TEXT_TYPES, ['color', 'colour', 'shade']),

        RecipeFakerCatalog.defineEntry('phone.number', 'Phone number', 'Phone', "faker.phone.number({ style: 'national' })", 'fake.phone_number', ['Phone', ...SHORT_TEXT_TYPES], ['phone', 'mobile', 'fax', 'telephone', 'cell', 'tel', 'contact number']),
        RecipeFakerCatalog.defineEntry('phone.digits', 'Phone number, digits only', 'Phone', 'faker.string.numeric(10)', "fake.numerify('##########')", ['Phone', ...SHORT_TEXT_TYPES], ['digits', 'raw', 'msisdn', 'sms']),

        RecipeFakerCatalog.defineEntry('lorem.word', 'One word', 'Text', 'faker.lorem.word()', 'fake.word', SHORT_TEXT_TYPES, ['word', 'tag', 'keyword', 'label', 'category', 'type', 'kind']),
        RecipeFakerCatalog.defineEntry('lorem.words', 'Three words', 'Text', 'faker.lorem.words(3)', "fake.words(nb=3) | join(' ')", SHORT_TEXT_TYPES, ['tags', 'keywords', 'topic', 'phrase']),
        RecipeFakerCatalog.defineEntry('lorem.sentence', 'Sentence', 'Text', 'faker.lorem.sentence()', 'fake.sentence', ANY_TEXT_TYPES, ['subject', 'summary', 'headline', 'sentence', 'caption', 'short description', 'reason', 'tagline']),
        RecipeFakerCatalog.defineEntry('lorem.paragraph', 'Paragraph', 'Text', 'faker.lorem.paragraph()', 'fake.paragraph', LONG_TEXT_TYPES, ['description', 'notes', 'note', 'comment', 'comments', 'details', 'body', 'about', 'bio', 'message', 'feedback', 'remarks', 'instructions']),
        RecipeFakerCatalog.defineEntry('lorem.paragraphs', 'Three paragraphs', 'Text', "faker.lorem.paragraphs(3, ' ')", "fake.paragraphs(nb=3) | join(' ')", ['LongTextArea', 'Html'], ['description', 'content', 'body', 'article', 'transcript', 'history', 'long']),
        RecipeFakerCatalog.defineEntry('lorem.slug', 'URL slug', 'Text', 'faker.lorem.slug()', 'fake.slug', SHORT_TEXT_TYPES, ['slug', 'path', 'permalink']),

        RecipeFakerCatalog.defineEntry('finance.iban', 'IBAN', 'Finance', 'faker.finance.iban()', 'fake.iban', SHORT_TEXT_TYPES, ['iban', 'bank']),
        RecipeFakerCatalog.defineEntry('finance.bic', 'SWIFT / BIC code', 'Finance', 'faker.finance.bic()', 'fake.swift', SHORT_TEXT_TYPES, ['swift', 'bic']),
        RecipeFakerCatalog.defineEntry('finance.routingNumber', 'ABA routing number', 'Finance', 'faker.finance.routingNumber()', 'fake.aba', SHORT_TEXT_TYPES, ['routing', 'routing number', 'aba', 'transit']),
        RecipeFakerCatalog.defineEntry('finance.accountNumber', 'Bank account number', 'Finance', 'faker.finance.accountNumber()', "fake.numerify('########')", SHORT_TEXT_TYPES, ['account number', 'accountnumber', 'bank account', 'acct']),
        RecipeFakerCatalog.defineEntry('finance.creditCardNumber', 'Credit card number', 'Finance', 'faker.finance.creditCardNumber()', 'fake.credit_card_number', SHORT_TEXT_TYPES, ['credit card', 'creditcard', 'card number', 'pan']),
        RecipeFakerCatalog.defineEntry('finance.creditCardCVV', 'Card security code (3 or 4 digits)', 'Finance', 'faker.finance.creditCardCVV()', 'fake.credit_card_security_code', SHORT_TEXT_TYPES, ['cvv', 'cvc', 'security code', 'card code']),
        RecipeFakerCatalog.defineEntry('finance.creditCardIssuer', 'Card brand', 'Finance', "faker.helpers.arrayElement(['Visa', 'Mastercard', 'American Express', 'Discover'])", 'random_choice("Visa", "Mastercard", "American Express", "Discover")', SHORT_TEXT_TYPES, ['card brand', 'card type', 'issuer']),
        RecipeFakerCatalog.defineEntry('finance.pin', 'PIN, 4 digits', 'Finance', 'faker.finance.pin()', "fake.numerify('####')", SHORT_TEXT_TYPES, ['pin', 'passcode']),
        RecipeFakerCatalog.defineEntry('finance.currencyCode', 'Currency code (USD)', 'Finance', 'faker.finance.currencyCode()', 'fake.currency_code', SHORT_TEXT_TYPES, ['currency', 'currencycode', 'iso code']),
        RecipeFakerCatalog.defineEntry('finance.currencyName', 'Currency name', 'Finance', 'faker.finance.currencyName()', 'fake.currency_name', SHORT_TEXT_TYPES, ['currency', 'currency name']),
        RecipeFakerCatalog.defineEntry('finance.amount.small', 'Amount, up to 1,000', 'Finance', 'faker.finance.amount({ min: 1, max: 1000, dec: 2 })', 'fake.pydecimal(min_value=1, max_value=1000, right_digits=2)', ['Currency'], ['amount', 'price', 'cost', 'fee', 'total', 'charge', 'payment', 'balance', 'tax', 'discount']),
        RecipeFakerCatalog.defineEntry('finance.amount.large', 'Amount, 1,000 to 1,000,000', 'Finance', 'faker.finance.amount({ min: 1000, max: 1000000, dec: 2 })', 'fake.pydecimal(min_value=1000, max_value=1000000, right_digits=2)', ['Currency'], ['revenue', 'budget', 'salary', 'income', 'sales', 'value', 'worth', 'contract', 'deal', 'arr', 'mrr']),

        RecipeFakerCatalog.defineEntry('number.int.quantity', 'Whole number, 1 to 100', 'Number', 'faker.number.int({ min: 1, max: 100 })', 'fake.random_int(min=1, max=100)', ['Number'], ['quantity', 'qty', 'count', 'units', 'items', 'seats', 'licenses', 'licences']),
        RecipeFakerCatalog.defineEntry('number.int.age', 'Age, 18 to 90', 'Number', 'faker.number.int({ min: 18, max: 90 })', 'fake.random_int(min=18, max=90)', ['Number'], ['age', 'years old']),
        RecipeFakerCatalog.defineEntry('number.int.rating', 'Rating, 1 to 5', 'Number', 'faker.number.int({ min: 1, max: 5 })', 'fake.random_int(min=1, max=5)', ['Number'], ['rating', 'score', 'stars', 'priority', 'rank', 'level', 'tier', 'grade']),
        RecipeFakerCatalog.defineEntry('number.int.year', 'Year, 1950 to 2030', 'Number', 'faker.number.int({ min: 1950, max: 2030 })', 'fake.random_int(min=1950, max=2030)', ['Number', ...SHORT_TEXT_TYPES], ['year', 'founded', 'established', 'vintage']),
        RecipeFakerCatalog.defineEntry('number.int.employees', 'Whole number, 1 to 10,000', 'Number', 'faker.number.int({ min: 1, max: 10000 })', 'fake.random_int(min=1, max=10000)', ['Number'], ['employees', 'headcount', 'size', 'population', 'members', 'visits', 'views']),
        RecipeFakerCatalog.defineEntry('number.int.percent', 'Whole percent, 0 to 100', 'Number', 'faker.number.int({ min: 0, max: 100 })', 'fake.random_int(min=0, max=100)', ['Percent', 'Number'], ['percent', 'percentage', 'pct', 'rate', 'probability', 'discount', 'completion', 'progress', 'share']),

        RecipeFakerCatalog.defineEntry('datatype.boolean', 'True or false', 'Checkbox', 'faker.datatype.boolean()', 'random_choice("true", "false")', ['Checkbox'], ['flag', 'checkbox', 'has', 'opt in', 'consent', 'allow']),
        RecipeFakerCatalog.defineEntry('datatype.boolean.mostlyTrue', 'Mostly true (80%)', 'Checkbox', 'faker.datatype.boolean({ probability: 0.8 })', 'random_choice("true", "true", "true", "true", "false")', ['Checkbox'], ['active', 'enabled', 'verified', 'approved', 'subscribed']),
        RecipeFakerCatalog.defineEntry('datatype.boolean.mostlyFalse', 'Mostly false (20%)', 'Checkbox', 'faker.datatype.boolean({ probability: 0.2 })', 'random_choice("true", "false", "false", "false", "false")', ['Checkbox'], ['do not', 'opt out', 'inactive', 'deleted', 'archived', 'disabled', 'blocked', 'exempt', 'primary']),

        RecipeFakerCatalog.defineEntry('string.uuid', 'UUID', 'Identifier', 'faker.string.uuid()', 'fake.uuid4', SHORT_TEXT_TYPES, ['uuid', 'guid', 'external id', 'externalid', 'key', 'token']),
        RecipeFakerCatalog.defineEntry('string.referenceCode', 'Reference code (AB-12345)', 'Identifier', "faker.string.alpha({ length: 2, casing: 'upper' }) + '-' + faker.string.numeric(5)", "fake.bothify(text='??-#####', letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ')", SHORT_TEXT_TYPES, ['code', 'sku', 'reference', 'ref', 'serial', 'invoice', 'order number', 'ticket', 'tracking', 'confirmation', 'case number']),
        RecipeFakerCatalog.defineEntry('commerce.isbn', 'ISBN-13', 'Identifier', 'faker.commerce.isbn(13)', 'fake.isbn13', SHORT_TEXT_TYPES, ['isbn', 'book']),
        RecipeFakerCatalog.defineEntry('commerce.upc', 'UPC barcode (12 digits)', 'Identifier', 'faker.commerce.upc()', 'fake.upc_a', SHORT_TEXT_TYPES, ['upc', 'barcode', 'gtin', 'ean']),
        RecipeFakerCatalog.defineEntry('vehicle.vin', 'Vehicle VIN', 'Identifier', 'faker.vehicle.vin()', 'fake.vin', SHORT_TEXT_TYPES, ['vin', 'chassis', 'vehicle identification']),
        RecipeFakerCatalog.defineEntry('vehicle.vrm', 'License plate', 'Identifier', 'faker.vehicle.vrm()', 'fake.license_plate', SHORT_TEXT_TYPES, ['plate', 'license plate', 'number plate', 'registration number']),
        RecipeFakerCatalog.defineEntry('system.semver', 'Version (1.2.3)', 'Identifier', 'faker.system.semver()', "fake.numerify('%.#.#')", SHORT_TEXT_TYPES, ['version', 'release', 'firmware']),
        RecipeFakerCatalog.defineEntry('system.fileName', 'File name', 'Identifier', 'faker.system.fileName()', 'fake.file_name', SHORT_TEXT_TYPES, ['file', 'filename', 'attachment', 'document']),
        RecipeFakerCatalog.defineEntry('system.fileExt', 'File extension', 'Identifier', 'faker.system.fileExt()', 'fake.file_extension', SHORT_TEXT_TYPES, ['file extension', 'file ext', 'file type']),
        RecipeFakerCatalog.defineEntry('system.mimeType', 'MIME type', 'Identifier', 'faker.system.mimeType()', 'fake.mime_type', SHORT_TEXT_TYPES, ['mime', 'content type', 'contenttype', 'format']),

        RecipeFakerCatalog.defineEntry('date.today', 'Today', 'Date', FAKER_JS_LOCAL_TODAY, "fake.date_between(start_date='today', end_date='today')", ['Date'], ['today', 'current', 'now']),
        RecipeFakerCatalog.defineEntry('date.next90Days', 'Date in the next 90 days', 'Date', "faker.date.soon({ days: 90 }).toISOString().split('T')[0]", "fake.date_between(start_date='today', end_date='+90d')", ['Date'], ['close', 'forecast', 'expected', 'estimated', 'delivery', 'ship']),
        RecipeFakerCatalog.defineEntry('date.past', 'Date in the past year', 'Date', "faker.date.past({ years: 1 }).toISOString().split('T')[0]", "fake.date_between(start_date='-1y', end_date='today')", ['Date'], ['created', 'start', 'opened', 'signed', 'joined', 'hired', 'purchase', 'purchased', 'since', 'past', 'effective', 'order']),
        RecipeFakerCatalog.defineEntry('date.recent', 'Date in the past 30 days', 'Date', "faker.date.recent({ days: 30 }).toISOString().split('T')[0]", "fake.date_between(start_date='-30d', end_date='today')", ['Date'], ['recent', 'last', 'contacted', 'activity', 'modified', 'updated', 'visit', 'visited']),
        RecipeFakerCatalog.defineEntry('date.soon', 'Date in the next 30 days', 'Date', "faker.date.soon({ days: 30 }).toISOString().split('T')[0]", "fake.date_between(start_date='today', end_date='+30d')", ['Date'], ['upcoming', 'soon', 'reminder']),
        RecipeFakerCatalog.defineEntry('date.future', 'Date in the next year', 'Date', "faker.date.soon({ days: 365 }).toISOString().split('T')[0]", "fake.date_between(start_date='today', end_date='+1y')", ['Date'], ['due', 'end', 'close', 'expiry', 'expiration', 'expires', 'renewal', 'deadline', 'next', 'followup', 'follow up', 'future', 'target', 'planned']),
        RecipeFakerCatalog.defineEntry('date.past90Days', 'Date in the past 90 days', 'Date', "faker.date.recent({ days: 90 }).toISOString().split('T')[0]", "fake.date_between(start_date='-90d', end_date='today')", ['Date'], ['quarter', 'previous', 'prior']),
        RecipeFakerCatalog.defineEntry('date.past5Years', 'Date in the past 5 years', 'Date', "faker.date.past({ years: 5 }).toISOString().split('T')[0]", "fake.date_between(start_date='-5y', end_date='today')", ['Date'], ['founded', 'established', 'original', 'first', 'anniversary', 'history']),
        RecipeFakerCatalog.defineEntry('date.thisMonth', 'Date in this month', 'Date', "faker.date.between(" + FAKER_JS_THIS_MONTH + ").toISOString().split('T')[0]", 'fake.date_this_month(before_today=True, after_today=True)', ['Date'], ['month', 'monthly', 'billing', 'invoice', 'statement']),
        RecipeFakerCatalog.defineEntry('date.thisYear', 'Date in this year', 'Date', "faker.date.between(" + FAKER_JS_THIS_YEAR + ").toISOString().split('T')[0]", 'fake.date_this_year(before_today=True, after_today=True)', ['Date'], ['year', 'yearly', 'annual', 'fiscal']),
        RecipeFakerCatalog.defineEntry('date.birthdate', 'Birth date, age 18 to 80', 'Date', "faker.date.birthdate({ mode: 'age', min: 18, max: 80 }).toISOString().split('T')[0]", 'fake.date_of_birth(minimum_age=18, maximum_age=80)', ['Date'], ['birth', 'birthday', 'birthdate', 'dob', 'born']),
        RecipeFakerCatalog.defineEntry('date.month', 'Month name', 'Date', 'faker.date.month()', 'fake.month_name', SHORT_TEXT_TYPES, ['month']),
        RecipeFakerCatalog.defineEntry('date.weekday', 'Day of the week', 'Date', 'faker.date.weekday()', 'fake.day_of_week', SHORT_TEXT_TYPES, ['day', 'weekday']),
        RecipeFakerCatalog.defineEntry('dateText.monthFirst', 'Date as text, MM/DD/YYYY', 'Date as text', "faker.date.past({ years: 1 }).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'UTC' })", "fake.date_between(start_date='-1y', end_date='today').strftime('%m/%d/%Y')", SHORT_TEXT_TYPES, DATE_AS_TEXT_KEYWORDS),
        RecipeFakerCatalog.defineEntry('dateText.dayFirst', 'Date as text, DD/MM/YYYY', 'Date as text', "faker.date.past({ years: 1 }).toLocaleDateString('en-GB', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'UTC' })", "fake.date_between(start_date='-1y', end_date='today').strftime('%d/%m/%Y')", SHORT_TEXT_TYPES, DATE_AS_TEXT_KEYWORDS),
        RecipeFakerCatalog.defineEntry('dateText.monthName', 'Date as text, Month DD, YYYY', 'Date as text', "faker.date.past({ years: 1 }).toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric', timeZone: 'UTC' })", "fake.date_between(start_date='-1y', end_date='today').strftime('%B %d, %Y')", SHORT_TEXT_TYPES, DATE_AS_TEXT_KEYWORDS),

        RecipeFakerCatalog.defineEntry('datetime.now', 'Now', 'Date and time', 'faker.defaultRefDate().toISOString()', "(fake.date_time_between(start_date='now', end_date='now'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['now', 'current', 'timestamp', 'today']),
        RecipeFakerCatalog.defineEntry('datetime.past', 'Date and time in the past year', 'Date and time', 'faker.date.past({ years: 1 }).toISOString()', "(fake.date_time_between(start_date='-1y', end_date='now'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['created', 'start', 'opened', 'signed', 'submitted', 'logged', 'received', 'past', 'since']),
        RecipeFakerCatalog.defineEntry('datetime.recent', 'Date and time in the past 7 days', 'Date and time', 'faker.date.recent({ days: 7 }).toISOString()', "(fake.date_time_between(start_date='-7d', end_date='now'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['recent', 'last', 'activity', 'modified', 'updated', 'login', 'seen', 'viewed']),
        RecipeFakerCatalog.defineEntry('datetime.future', 'Date and time in the next year', 'Date and time', 'faker.date.soon({ days: 365 }).toISOString()', "(fake.date_time_between(start_date='now', end_date='+1y'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['due', 'end', 'close', 'expiry', 'expiration', 'expires', 'scheduled', 'appointment', 'meeting', 'next', 'deadline', 'future']),
        RecipeFakerCatalog.defineEntry('datetime.past90Days', 'Date and time in the past 90 days', 'Date and time', 'faker.date.recent({ days: 90 }).toISOString()', "(fake.date_time_between(start_date='-90d', end_date='now'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['quarter', 'previous', 'prior']),
        RecipeFakerCatalog.defineEntry('datetime.next30Days', 'Date and time in the next 30 days', 'Date and time', 'faker.date.soon({ days: 30 }).toISOString()', "(fake.date_time_between(start_date='now', end_date='+30d'))" + SNOWFAKERY_DATETIME_FORMAT, ['DateTime'], ['upcoming', 'soon', 'reminder', 'start'])

    ]);

    // AN ID THE PANEL POSTED: ONLY A STRING THAT NAMES AN ENTRY, NEVER A PROTOTYPE KEY
    static findEntry(entryId: unknown): IRecipeFakerCatalogEntry | undefined {
        return typeof entryId === 'string' ? this.entries.find(entry => entry.entryId === entryId) : undefined;
    }

    static listEntriesForField(field: IRecipeFakerCatalogField): IRecipeFakerCatalogEntry[] {
        if ( GEOLOCATION_COMPONENT_SUFFIXES.some(suffix => String(field.fieldApiName).endsWith(suffix)) ) {
            return [];
        }
        return this.entries.filter(entry => entry.fieldTypes.includes(field.fieldType));
    }

    static canFillField(entry: IRecipeFakerCatalogEntry, field: IRecipeFakerCatalogField): boolean {
        return this.listEntriesForField(field).includes(entry);
    }

    /*
        The words of a field's name: an api name split at "__" (namespace and suffix), "_" and each
        lower-to-upper or acronym-to-word change, and a label at anything not a letter or digit, in
        lower case. "ns__Billing_City__c" → ns, billing, city; "MailingPostalCode" → mailing, postal,
        code; "URLPath" → url, path. The suffix "__c" (and "__s", "__r") is no word of the field's.
    */
    static splitNameIntoWords(name: string): string[] {
        return String(name ?? '')
            .replace(/__[a-z]$/i, '')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .split(/[^A-Za-z0-9]+/)
            .filter(word => word !== '')
            .map(word => word.toLowerCase());
    }

    /*
        Every entry for the field's type: first those whose keywords appear in its api name or label,
        most keywords matched first, under "Suggested"; then the rest under "Other", in catalog order.
        A keyword of several words matches only where they follow each other in one name.
        Within either group a recommended entry comes before one that is not, where they otherwise tie.
    */
    static rankForField(field: IRecipeFakerCatalogField): IRecipeFakerCatalogRanking {

        const fieldNames = [field.fieldApiName, field.fieldLabel ?? ''].map(name => ' ' + this.splitNameIntoWords(name).join(' ') + ' ');
        const countMatchedKeywords = (entry: IRecipeFakerCatalogEntry) =>
            entry.keywords.filter(keyword => fieldNames.some(fieldName => fieldName.includes(' ' + keyword + ' '))).length;

        const recommendedFirst = (first: IRecipeFakerCatalogEntry, second: IRecipeFakerCatalogEntry) => Number(second.isRecommended) - Number(first.isRecommended);

        const scoredEntries = this.listEntriesForField(field).map((entry, catalogIndex) => ({ entry, catalogIndex, matchCount: countMatchedKeywords(entry) }));
        const suggestedEntries = scoredEntries.filter(scored => scored.matchCount > 0)
            .sort((first, second) => second.matchCount - first.matchCount || recommendedFirst(first.entry, second.entry) || first.catalogIndex - second.catalogIndex)
            .map(scored => scored.entry);

        return {
            suggestedEntries: suggestedEntries,
            otherEntries: scoredEntries.filter(scored => scored.matchCount === 0)
                .sort((first, second) => recommendedFirst(first.entry, second.entry) || first.catalogIndex - second.catalogIndex)
                .map(scored => scored.entry)
        };

    }

    // WHAT THE LIST'S SEARCH BOX MATCHES: LABEL, CATEGORY, KEYWORDS AND THE EXPRESSION SHOWN, WITHOUT CASE
    static matchesSearch(entry: IRecipeFakerCatalogEntry, backend: RecipeFakerBackend, searchText: string): boolean {
        const query = String(searchText ?? '').trim().toLowerCase();
        if ( query === '' ) {
            return true;
        }
        return [entry.label, entry.category, entry.expressions[backend], ...entry.keywords].some(text => text.toLowerCase().includes(query));
    }

}
