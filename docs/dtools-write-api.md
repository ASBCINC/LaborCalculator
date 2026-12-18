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
