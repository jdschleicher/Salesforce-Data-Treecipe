# SOQL & SOSL Query Templates

Generated: 2026-12-01T09-00-00
Objects: Account, Opportunity, Quote

---

## Account

### Base Query

```sql
SELECT Id,
       BillingAddress,
       ShippingAddress
FROM Account
```

### Parent-to-Child Queries

```sql
-- Children: Opportunity (via AccountId)
-- Note: Verify 'Opportunitys' is the correct Child Relationship Name
SELECT Id,
    (SELECT Id
     FROM Opportunitys)
FROM Account
```

### SOSL Template

```sosl
FIND {searchTerm} IN ALL FIELDS
RETURNING Account(Id)
```

---

## Opportunity

### Base Query

```sql
SELECT Id,
       AccountId
FROM Opportunity
```

### Child-to-Parent Queries

```sql
-- Lookup to Account via AccountId
SELECT Id,
       AccountId,
       Account.BillingAddress,
       Account.ShippingAddress
FROM Opportunity
```

### Parent-to-Child Queries

```sql
-- Children: Quote (via OpportunityId)
-- Note: Verify 'Quotes' is the correct Child Relationship Name
SELECT Id,
    (SELECT Id, Name, BillingStreet, BillingCity, BillingState, BillingPostalCode
     FROM Quotes)
FROM Opportunity
```

### SOSL Template

```sosl
FIND {searchTerm} IN ALL FIELDS
RETURNING Opportunity(Id)
```

---

## Quote

### Base Query

```sql
SELECT Id,
       Name,
       OpportunityId,
       BillingStreet,
       BillingCity,
       BillingState,
       BillingPostalCode,
       BillingCountry,
       ShippingStreet,
       ShippingCity,
       ShippingState,
       ShippingPostalCode,
       ShippingCountry,
       QuoteToStreet,
       QuoteToCity,
       QuoteToState,
       QuoteToPostalCode,
       QuoteToCountry,
       AdditionalStreet,
       AdditionalCity,
       AdditionalState,
       AdditionalPostalCode,
       AdditionalCountry,
       BillingAddress,
       ShippingAddress,
       QuoteToAddress,
       AdditionalAddress
FROM Quote
```

### Child-to-Parent Queries

```sql
-- Lookup to Opportunity via OpportunityId
SELECT Id,
       OpportunityId
FROM Quote
```

### SOSL Template

```sosl
FIND {searchTerm} IN ALL FIELDS
RETURNING Quote(Id, Name, BillingStreet, BillingCity, BillingState, BillingPostalCode, BillingCountry, ShippingStreet, ShippingCity, ShippingState, ShippingPostalCode, ShippingCountry, QuoteToStreet, QuoteToCity, QuoteToState, QuoteToPostalCode, QuoteToCountry, AdditionalStreet, AdditionalCity, AdditionalState, AdditionalPostalCode, AdditionalCountry)
```

---