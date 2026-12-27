# Entity Relationship Diagram

This diagram illustrates the object model for the Salesforce entities in this Treecipe tree.
Each entity block lists its typed fields (string, number, date, datetime, boolean).
Lookup relationships are shown with `|o--o{` cardinality (optional parent).
MasterDetail relationships are shown with `||--o{` cardinality (required parent).
Cross-tree relationships are excluded — only objects present in this recipe are shown.

Generated: 2026-12-01T09-00-00
Objects: Account, Opportunity, Quote

---

```mermaid
erDiagram
    Account {
        id Id
    }
    Opportunity {
        id Id
    }
    Quote {
        id Id
        string Name
        string BillingStreet
        string BillingCity
        string BillingState
        string BillingPostalCode
        string BillingCountry
        string ShippingStreet
        string ShippingCity
        string ShippingState
        string ShippingPostalCode
        string ShippingCountry
        string QuoteToStreet
        string QuoteToCity
        string QuoteToState
        string QuoteToPostalCode
        string QuoteToCountry
        string AdditionalStreet
        string AdditionalCity
        string AdditionalState
        string AdditionalPostalCode
        string AdditionalCountry
    }

    Account |o--o{ Opportunity : "AccountId"
    Opportunity |o--o{ Quote : "OpportunityId"
```