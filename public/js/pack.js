export const PACK = {
  "vertical": "shelter",
  "schemaType": "AnimalShelter",
  "statuses": [
    {
      "id": "available",
      "label": "Available",
      "public": true
    },
    {
      "id": "pending",
      "label": "Adoption pending",
      "public": true
    },
    {
      "id": "fostered",
      "label": "In foster",
      "public": false
    },
    {
      "id": "medical_hold",
      "label": "Medical hold",
      "public": false
    },
    {
      "id": "adopted",
      "label": "Adopted",
      "public": false
    },
    {
      "id": "archived",
      "label": "Archived",
      "public": false
    }
  ],
  "defaultStatus": "available",
  "publicFields": [
    {
      "key": "species",
      "label": "Species",
      "type": "select",
      "options": [
        "Dog",
        "Cat",
        "Other"
      ],
      "required": true,
      "filter": true,
      "card": false,
      "maxLength": 40
    },
    {
      "key": "breed",
      "label": "Breed",
      "type": "text",
      "required": true,
      "filter": false,
      "card": true,
      "maxLength": 60
    },
    {
      "key": "sex",
      "label": "Sex",
      "type": "select",
      "options": [
        "Male",
        "Female",
        "Unknown"
      ],
      "required": true,
      "filter": false,
      "card": false,
      "maxLength": 12
    },
    {
      "key": "ageText",
      "label": "Age",
      "type": "text",
      "required": true,
      "filter": false,
      "card": true,
      "maxLength": 40
    },
    {
      "key": "size",
      "label": "Size",
      "type": "select",
      "options": [
        "Small",
        "Medium",
        "Large"
      ],
      "required": true,
      "filter": true,
      "card": false,
      "maxLength": 12
    },
    {
      "key": "temperament",
      "label": "Temperament",
      "type": "textarea",
      "required": true,
      "filter": false,
      "card": false,
      "maxLength": 200
    }
  ],
  "privateFields": [
    {
      "key": "internalNotes",
      "label": "Internal notes",
      "type": "textarea",
      "maxLength": 4000
    }
  ],
  "card": {
    "titleField": "title",
    "subtitleField": "breed",
    "badgeField": "status"
  },
  "filters": [
    "species",
    "size"
  ],
  "emptyState": {
    "title": "No pets listed right now",
    "body": "Check back soon or contact us."
  }
};
