# CoreCheck user guide

CoreCheck keeps the register of your plant, its documents, the checks done on
it and the Defects found. What you see depends on your role and your sites, so
some buttons below may not appear for you.

- [Everyone](#everyone) · [Operatives and Technicians](#operatives-and-technicians) ·
  [Supervisors and Managers](#supervisors-and-managers) · [Admins](#admins)

## Everyone

**Signing in.** Use the username and PIN your administrator gave you. The first
time, you choose your own 6-digit PIN. You can be signed in on one browser at a
time: signing in on another ends the first. If you forget your PIN, ask your
administrator to reset it.

**Plant status.**

| Status | Meaning |
| --- | --- |
| Pending Reception | Registered, but its reception check is not finished |
| Awaiting Approval | Reception submitted; a Supervisor, Manager or Admin decides |
| Approved/Online | May be used |
| Restricted/Offline | Must not be used; the plant's page says why |

**Finding plant.** Search the Plant page, or scan the QR label on the machine.

**Notifications.** The bell shows what needs you. Choose what else you receive,
by email or on your phone, under **My profile**. Some safety notices cannot be
turned off.

## Operatives and Technicians

**Doing a check in the mobile app**

1. Open **My checks** and choose the check.
2. Answer each question. A failed answer may ask for a comment or a photo.
3. Choose **Submit check**. If something is missing, the app lists it.

**Without a signal.** Keep working: answers and photos are saved on the phone
and shown under **Waiting to sync**. They are sent when you are connected and
the app is open. Do not sign out or remove the app before they are sent.
If someone else submitted the same check first, theirs is kept and you are told.

**Repairs (Technicians).** Open the Defect, choose **Start work**, record the
corrective action and photos, then **Save work**. When the Defect needs a
verification check, it cannot be closed until that check passes. Closing a
Defect does not put the plant back in service: a Supervisor, Manager or Admin
does that.

**Registering plant (Operatives).** Plant > **Register plant**, then complete
its reception check.

## Supervisors and Managers

**Start with the Dashboard.** Every figure opens the list of records behind it.
Red figures with a warning sign need attention first.

**Review checks.** Checks > **Awaiting review**. Approve, return for correction
with a comment, or reject. You cannot approve work you did yourself where your
organisation requires a second person.

**Assign work.** Checks > **Assign check** for a single check. Regular checks
come from schedules.

**Take plant out of service, or return it.** On the plant's page. Return is
refused while something still blocks it, such as an open Defect or an expired
mandatory document, and the page lists what. A Manager can override with a
reason, which is recorded.

**Reports.** Choose a report, set the filters, then **Export** to Excel, CSV or
PDF. The file holds the same records as the screen. If it is too long (20,000
rows for Excel and CSV, 2,000 for PDF), narrow it, for example by date.

**Managers also have, under Manage:**

- **Users**: add people at your sites, or import many from a file.
- **Audit history**: who did what at your sites. It cannot be changed.
- **Cold storage**: finished records past your organisation's retention period.
  Open one to read it, or choose **Retrieve** to use it again. A retrieved
  record stays in use for 90 days.

## Admins

**Setting up, in this order**

1. **Sites**, **Teams** and **Disciplines**
2. **Plant types**, **Companies** and **Document types**, including which
   documents each plant type must have
3. **Templates**: write the questions, choose which failures raise a Defect,
   then publish
4. **Users**, one by one or from a file
5. Plant, one by one or with **Import**
6. **Schedules** for regular checks

**Importing users**

1. Manage > Users > **Import** > **Download template**, and fill it in.
2. Upload it. Each row shows Ready or what to correct; correct it there.
3. Import the ready rows. **Usernames and temporary PINs are shown only once**:
   download them before you close the page. If one is lost, use Reset PIN.

An active user needs a free licensed seat. Inactive users do not use one.

**Changing a template.** Published versions never change. Edit makes a new
draft; checks already done keep the version they were done on.

**Organisation.** Manage > **Organisation** shows your organisation's details,
time zone, licence dates and seats. CoreCheck changes them for you.

**Data retention.** Manage > **Data retention** sets how long finished records
stay in everyday lists: 2 years unless you change it, from 1 to 10. After that
they move to cold storage. Nothing is deleted. Before you shorten the period
the page shows how many records will move.

**When your CoreCheck account expires** you can still view and export, but not
make changes. Contact CoreCheck to renew.
