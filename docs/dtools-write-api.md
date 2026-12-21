# D-Tools Cloud internal write calls (recorded Dec 18, 2026)

Recorded in Anthony's signed-in D-Tools tab while he scheduled a test task on project 52191 (then deleted it).
Base: https://api.d-tools.cloud/ with the app's own headers (Authorization, Ocp-Apim-Subscription-Key, DTToken),
captured the same way scripts/evening_pull.mjs does. Undocumented: D-Tools can change these without notice.

| Step | Call | Body |
|---|---|---|
| Find project tasks | POST Project/api/v1/ProjectTasks/GetProjectTasks | {projectIds:[pid], page, pageSize, sort:"GroupOrder,Order", ...} |
| Task groups (where the task goes) | GET Project/api/v1/ProjectTaskGroups/GetProjectTaskGroups?projectId= | |
| Create task | POST Project/api/v1/ProjectTasks/CreateProjectTask?projectId= | {name, groupId, statusId:1, status:"New", dueDate:null, color, resourceIds:[], resources:[], isNew:true, ...} -> task (id) |
| Assign users | POST Project/api/v1/ProjectTaskResources/AddProjectTaskResources?taskId= | [userId, ...] (ids from Catalog/api/v1/Users/GetUsers) |
| Attach files | POST Project/api/v1/ProjectTaskFiles/AddProjectTaskFiles?taskId= | [projectFileId, ...]: links files ALREADY on the project (GET Project/api/v1/ProjectFiles/GetProjectFiles?projectId=) |
| Add parts | POST Project/api/v1/ProjectTaskItems/AddProjectTaskItems | {taskId, itemIds:[projectItemId...], allItems:false}: links the project's existing approved items (POST ProjectItems/GetProjectItems?projectId= with approved:true); does NOT change the project's item list or pricing. allItems:true likely adds all. |
| Put it on the calendar | POST Project/api/v1/Events/CreateProjectEvents | {projectId, dates:["YYYY-MM-DD"], spanDays:1, startTime:"9:00:00", endTime:"17:00:00", categoryId, color, description, resourceIds:[...], taskIds:[taskId]} |
| Delete task | DELETE Project/api/v1/ProjectTasks/DeleteProjectTasks?projectId=&ids= | |

Not seen yet: uploading a NEW file to the project (he attached an existing project file), applying a checklist template
(Catalog/api/v1/ChecklistTemplates/GetChecklistTemplates was read), crews (Catalog/api/v1/Crews/GetCrews was read).

## v11.69.0: installer task status and file upload (recorded Dec 18, 2026)
- Completed: `PUT Project/api/v1/ProjectTasks/MarkProjectTasksAsCompleted?projectId=<id>&ids=<taskId[,taskId]>&date=MM-DD-YYYY` (no body)
- In Progress (or any field): `POST Project/api/v1/ProjectTasks/UpdateProjectTaskFields?id=<taskId>` body `[{"field":"statusId","value":2}]` (status ids 1 New, 2 In Progress, 3 Completed)
- Task list: `POST Project/api/v1/ProjectTasks/GetProjectTasks2` `{includeNullOrEmptyDuDate:true, projectIds:[id], resourceIds:[], statusIds:[1,2,3], search:'', sort:'DueDate', page:1, pageSize:500}` -> `{projectTasks:[{id,name,statusId,status,resourceIds,dueDate,scheduledDate,…}]}`
- File on a task: `POST fileupload/api/v1/ProjectFileUpload/BulkUploadProjectTaskFiles?taskId=<taskId>` multipart FormData, field `files` (send WITHOUT a Content-Type header so the browser sets the boundary) -> `{uploaded:[{id,name,url}]}`
- Used by scripts/dtools_jobs.mjs (JOBSYNC) from the hourly push.

## v11.71.0: items and notes (recorded Dec 18, 2026)
- Item install status: `PUT Project/api/v1/ProjectItems/UpdateProjectItemFields?id=<projectItemId>` body `[{"field":"installStatusId","value":<id>}]`. Ids from `GET Catalog/api/v1/ItemInstallStatuses/GetItemInstallStatuses` (ASBC: 1500 Planned, 1501 STAGED, 1502 Returned, 1886 Delivered to Site, 1503 Installed).
- Items: `POST Project/api/v1/ProjectItems/GetProjectItems?projectId=<id>` (body as in the bookmark) -> `{items:[{id, type ('Product'|'Labor'), model, shortName, quantity, location, category, clientSupplied, orderStatus, orderEtaDate, installStatus, installStatusId, projectTaskId, …}]}`. There is NO serial-number field on project items (serials live on inventory assets only), so serials go to a project note.
- Add a project note: `POST Catalog/api/v1/Notes/CreateProjectNote` `{id:0, objectId:<projectId>, content:'<p>…</p>', correlationId:null, recipientIds:[], isPinned:false}` -> `{id, by, createdOn, …}`.
- Read notes: `GET Catalog/api/v1/Activities/GetActivities?entityId=22&objectId=<projectId>&includeActivities=false&includeNotes=true&page=1&pageSize=20&activitySource=0` -> `{activities:[{id, typeId 3, content (HTML), user, createdOn (UTC, no Z), …}]}`.

## v11.74.0: time off (found Dec 21, 2026)
- Reasons: `GET Catalog/api/v1/ResourceCommitmentReasons/GetResourceCommitmentReasons?classId=1&activeOnly=true` (Absence: 277 PTO, 278 Sick); `classId=2` (Contention: 539 Other Work).
- Create: `POST Catalog/api/v1/ResourceCommitments/CreateResourceCommitment` `{resourceId:<userId>, reasonId, dates:["YYYY-MM-DD",…], allDay:true, note}` -> `{id, …, days:[…]}`.
- Delete (= cancel): `PUT Catalog/api/v1/ResourceCommitments/CancelResourceCommitment?id=<id>` (no body); the entry stays with isCancelled:true.
- List: `GET Catalog/api/v1/ResourceCommitments/GetResourceCommitments?resourceId=&startDate=&endDate=`. Update: `PUT …/UpdateResourceCommitment?id=` (body = the commitment).
