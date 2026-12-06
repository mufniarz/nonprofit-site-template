rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function adminDoc() {
      return /databases/$(database)/documents/admins/$(request.auth.uid);
    }
    function isActiveAdmin() {
      return request.auth != null
        && exists(adminDoc())
        && get(adminDoc()).data.pending == false
        && get(adminDoc()).data.disabled == false;
    }
    function isOwner() {
      return isActiveAdmin() && get(adminDoc()).data.role == 'owner';
    }

    function validSiteConfig() {
      return request.resource.data.keys().hasOnly([
        'name','tagline','description','vertical','schemaType','phone','whatsapp',
        'email','address','geo','timezone','hours','theme','locale','currency','social'])
        && request.resource.data.vertical is string
        && request.resource.data.schemaType is string;
    }

    match /config/site {
      allow read: if true;
      allow create: if isOwner() && validSiteConfig();
      allow update: if isOwner() && validSiteConfig()
        && request.resource.data.vertical == resource.data.vertical
        && request.resource.data.schemaType == resource.data.schemaType;
    }
    match /config/ops  { allow read: if true;              allow write: if isOwner(); }
    match /internal/{doc} {
      allow read:  if isActiveAdmin();
      allow write: if isOwner();
    }

    match /catalogue/{id} {
      // Direct document reads keep the 45-day staleness gate. List queries cannot
      // express a request.time bound in Firestore (production query analysis rejects
      // it), so the public list is gated on `public` and the client filters
      // visibleUntil; an hourly archive function flips stale items to public:false.
      allow get: if
        (resource.data.public == true && resource.data.visibleUntil > request.time)
        || (request.auth != null && isActiveAdmin());
      allow list: if
        (resource.data.public == true)
        || (request.auth != null && isActiveAdmin());
      allow create: if isActiveAdmin() && validListing();
      allow update: if isActiveAdmin() && (validListing() || validReorder());
      allow delete: if isActiveAdmin();
    }
    function validListing() {
      return request.resource.data.keys().hasOnly(__PUBLIC_CATALOGUE_KEYS__)
        && request.resource.data.status is string
        && request.resource.data.status in __STATUSES__
        && request.resource.data.sortOrder is number
        && request.resource.data.featured is bool
        && request.resource.data.public is bool
        && request.resource.data.public == (request.resource.data.status in __PUBLIC_STATUSES__)
        && request.resource.data.photos is list
        && request.resource.data.photos.size() <= 6
        && request.resource.data.title is string
        && request.resource.data.title.size() > 0
        && request.resource.data.title.size() <= 120
        && request.resource.data.subtitle is string
        && request.resource.data.subtitle.size() <= 160
        && request.resource.data.description is string
        && request.resource.data.description.size() <= 2000
        && request.resource.data.lastConfirmedAt is timestamp
        && request.resource.data.lastConfirmedAt <= request.time
        && request.resource.data.updatedAt == request.time
        && request.resource.data.visibleUntil
           == request.resource.data.lastConfirmedAt + duration.value(45, 'd')
        && __PUBLIC_FIELD_CHECKS__;
    }

    match /catalogue_private/{id} {
      allow read: if isActiveAdmin();
      allow create, update: if isActiveAdmin()
        && request.resource.data.keys().hasOnly(['internalNotes','photosContainPeople','photoConsent'])
        && request.resource.data.internalNotes is string
        && request.resource.data.internalNotes.size() <= 4000
        && request.resource.data.photosContainPeople is bool
        && request.resource.data.photoConsent is list
        && request.resource.data.photoConsent.size() <= 6;
      allow delete: if isActiveAdmin();
    }

    // Drag-to-reorder writes only sortOrder; everything else must stay untouched.
    function validReorder() {
      return request.resource.data.diff(resource.data).affectedKeys().hasOnly(['sortOrder'])
        && request.resource.data.sortOrder is number;
    }

    // Public contact form: anon create; the onMessageCreated trigger emails the org.
    match /messages/{id} {
      allow create: if request.resource.data.keys().hasOnly(['name','email','message','createdAt'])
        && request.resource.data.name is string
        && request.resource.data.name.size() > 0 && request.resource.data.name.size() <= 80
        && request.resource.data.email is string
        && request.resource.data.email.size() > 0 && request.resource.data.email.size() <= 120
        && request.resource.data.email.matches('.*@.*')
        && request.resource.data.message is string
        && request.resource.data.message.size() > 0 && request.resource.data.message.size() <= 2000
        && request.resource.data.createdAt == request.time;
      allow read: if isActiveAdmin();
      allow update, delete: if false;
    }

    // Owner asks to add an editor; the onAdminRequestCreated trigger creates the
    // auth user, writes admins/{uid}, emails the invite, then deletes the request.
    match /adminRequests/{id} {
      allow create: if isOwner()
        && request.resource.data.keys().hasOnly(['email','requestedBy','createdAt'])
        && request.resource.data.email is string
        && request.resource.data.email.size() > 0 && request.resource.data.email.size() <= 254
        && request.resource.data.email.matches('.*@.*')
        && request.resource.data.requestedBy == request.auth.uid
        && request.resource.data.createdAt == request.time;
      allow read: if isActiveAdmin();
      allow update, delete: if false;
    }

    match /admins/{uid} {
      allow read: if request.auth != null && (request.auth.uid == uid || isOwner());
      allow create: if request.auth != null && request.auth.uid == uid
        && request.resource.data.keys().hasOnly(['email','role','pending','disabled','addedAt','inviteCode'])
        && request.resource.data.pending == true
        && request.resource.data.role == 'editor'
        && request.resource.data.disabled == false
        && request.resource.data.email is string
        && request.resource.data.email.size() > 0
        && request.resource.data.email.size() <= 254
        && request.resource.data.addedAt == request.time
        && request.resource.data.inviteCode is string
        && request.resource.data.inviteCode.size() >= 16
        && request.resource.data.inviteCode.size() <= 128
        && request.resource.data.inviteCode.matches('^[A-Za-z0-9_-]+$')
        && request.auth.token.email is string
        && request.resource.data.email.lower() == request.auth.token.email.lower()
        && get(/databases/$(database)/documents/invites/$(request.resource.data.inviteCode)).data.invitedEmail.lower() == request.auth.token.email.lower()
        && get(/databases/$(database)/documents/invites/$(request.resource.data.inviteCode)).data.expiresAt > request.time;
      allow update: if request.auth != null && isOwner() && validAdminTransition();
      allow delete: if false;
    }
    function validAdminTransition() {
      return
        (resource.data.pending == true
          && request.resource.data.pending == false
          && request.resource.data.approvedBy == request.auth.uid
          && request.resource.data.approvedAt == request.time
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['pending','approvedBy','approvedAt']))
        || (request.resource.data.role != resource.data.role
          && request.resource.data.role in ['owner','editor']
          && request.resource.data.roleChangedBy == request.auth.uid
          && request.resource.data.roleChangedAt == request.time
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['role','roleChangedAt','roleChangedBy']))
        || (resource.data.disabled == false
          && request.resource.data.disabled == true
          && request.resource.data.disabledBy == request.auth.uid
          && request.resource.data.disabledAt == request.time
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['disabled','disabledBy','disabledAt']))
        || (resource.data.disabled == true
          && request.resource.data.disabled == false
          && request.resource.data.enabledBy == request.auth.uid
          && request.resource.data.enabledAt == request.time
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['disabled','enabledBy','enabledAt']));
    }

    match /invites/{code} {
      allow read: if false;
      allow create: if isOwner()
        && request.resource.data.keys().hasOnly(['invitedEmail','expiresAt','createdBy'])
        && request.resource.data.invitedEmail is string
        && request.resource.data.invitedEmail.size() > 0
        && request.resource.data.invitedEmail.size() <= 254
        && request.resource.data.createdBy == request.auth.uid
        && request.resource.data.expiresAt > request.time
        && request.resource.data.expiresAt <= request.time + duration.value(7, 'd');
      allow update: if false;
      allow delete: if isOwner();
    }

    match /auditLog/{eventId} {
      allow read: if isOwner();
      allow create: if isOwner()
        && request.resource.data.keys().hasOnly(['eventAt','actor','event','target','detail'])
        && request.resource.data.eventAt == request.time
        && request.resource.data.actor == request.auth.uid
        && request.resource.data.event in ['approve','role_change','disable','enable']
        && request.resource.data.target is string
        && request.resource.data.target.matches('^[A-Za-z0-9_-]{1,128}$')
        && request.resource.data.detail is string
        && request.resource.data.detail.size() <= 2000;
      allow update, delete: if false;
    }
  }
}
