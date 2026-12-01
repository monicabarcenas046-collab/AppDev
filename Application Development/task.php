<?php
session_start();
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
require_once __DIR__ . "/db.php";
require_once __DIR__ . "/require_approved_student.php";
$userId = requireApprovedStudentSession($conn);
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";
$input = json_decode(file_get_contents("php://input"), true);
$input = is_array($input) ? $input : [];

function taskRespond(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function requireTaskGroup(mysqli $conn, int $groupId, int $userId): void {
    $stmt = $conn->prepare("SELECT gm.group_id FROM group_members gm JOIN `groups` g ON g.id = gm.group_id WHERE gm.group_id = ? AND gm.user_id = ? AND g.approval_status = 'approved' LIMIT 1");
    if (!$stmt) taskRespond(500, ["success" => false, "message" => "Could not verify group access."]);
    $stmt->bind_param("ii", $groupId, $userId);
    $stmt->execute();
    if (!$stmt->get_result()->fetch_assoc()) taskRespond(403, ["success" => false, "message" => "You do not have access to this group."]);
}

function listTasks(mysqli $conn, int $userId, int $groupId = 0): array {
    $sql = "SELECT t.id, t.group_id AS groupId, g.name AS groupName, t.title, t.description,
                   t.status, t.due_date AS dueDate, t.assigned_to AS assignedToId,
                   u.full_name AS assignedTo, t.created_at AS createdAt
            FROM tasks t JOIN `groups` g ON g.id = t.group_id
            JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
            LEFT JOIN users u ON u.id = t.assigned_to
            WHERE g.approval_status = 'approved'";
    if ($groupId > 0) $sql .= " AND t.group_id = ?";
    $sql .= " ORDER BY t.id DESC";
    $stmt = $conn->prepare($sql);
    if (!$stmt) taskRespond(500, ["success" => false, "message" => "Could not load tasks."]);
    if ($groupId > 0) $stmt->bind_param("ii", $userId, $groupId);
    else $stmt->bind_param("i", $userId);
    $stmt->execute();
    $rows = [];
    $result = $stmt->get_result();
    while ($row = $result->fetch_assoc()) {
        $row["id"] = (int)$row["id"];
        $row["groupId"] = (int)$row["groupId"];
        $row["assignedToId"] = $row["assignedToId"] === null ? null : (int)$row["assignedToId"];
        $rows[] = $row;
    }
    return $rows;
}

if ($method === "GET") {
    $groupId = (int)($_GET["group_id"] ?? 0);
    if ($groupId > 0) requireTaskGroup($conn, $groupId, $userId);
    taskRespond(200, ["success" => true, "tasks" => listTasks($conn, $userId, $groupId)]);
}

if ($method === "POST") {
    if (($input["action"] ?? "") === "import_legacy") {
        $legacyTasks = $input["tasks"] ?? [];
        if (!is_array($legacyTasks)) taskRespond(400, ["success" => false, "message" => "Invalid legacy tasks."]);
        $groups = [];
        $groupsStmt = $conn->prepare("SELECT g.id, g.name FROM `groups` g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ? AND g.approval_status = 'approved'");
        $groupsStmt->bind_param("i", $userId); $groupsStmt->execute();
        $groupResult = $groupsStmt->get_result(); while ($group = $groupResult->fetch_assoc()) $groups[mb_strtolower($group["name"])] = (int)$group["id"];
        $insert = $conn->prepare("INSERT INTO tasks (group_id, title, description, status, due_date, assigned_to) VALUES (?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, 0))");
        $existsStmt = $conn->prepare("SELECT id FROM tasks WHERE group_id = ? AND title = ? AND COALESCE(description, '') = ? AND status = ? AND COALESCE(due_date, '') = ? AND COALESCE(assigned_to, 0) = ? LIMIT 1");
        if (!$insert || !$existsStmt) taskRespond(500, ["success" => false, "message" => "Could not import tasks."]);
        $imported = 0;
        $remaining = 0;
        foreach ($legacyTasks as $task) {
            if (!is_array($task) || empty($task["title"])) continue;
            $groupId = $groups[mb_strtolower((string)($task["groupName"] ?? ""))] ?? 0;
            if (!$groupId) { $remaining++; continue; }
            $status = ($task["status"] ?? "todo") === "inProgress" ? "in_progress" : (string)($task["status"] ?? "todo");
            if (!in_array($status, ["todo", "in_progress", "completed"], true)) $status = "todo";
            $date = (string)($task["dueDate"] ?? "");
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) $date = "";
            $assignedId = 0;
            $assigneeName = trim((string)($task["assignedTo"] ?? ""));
            if ($assigneeName !== "") {
                $member = $conn->prepare("SELECT u.id FROM users u JOIN group_members gm ON gm.user_id = u.id WHERE gm.group_id = ? AND u.full_name = ? AND u.approval_status = 'approved' LIMIT 1");
                $member->bind_param("is", $groupId, $assigneeName); $member->execute();
                if ($found = $member->get_result()->fetch_assoc()) $assignedId = (int)$found["id"];
            }
            $title = mb_substr(trim((string)$task["title"]), 0, 150);
            $description = (string)($task["description"] ?? "");
            $existsStmt->bind_param("issssi", $groupId, $title, $description, $status, $date, $assignedId);
            $existsStmt->execute();
            if ($existsStmt->get_result()->fetch_assoc()) continue;
            $insert->bind_param("issssi", $groupId, $title, $description, $status, $date, $assignedId);
            if ($insert->execute()) $imported++;
        }
        taskRespond(200, ["success" => true, "imported" => $imported, "remaining" => $remaining, "tasks" => listTasks($conn, $userId)]);
    }
    $groupId = (int)($input["group_id"] ?? 0);
    $title = trim((string)($input["title"] ?? ""));
    $description = trim((string)($input["description"] ?? ""));
    $dueDate = trim((string)($input["due_date"] ?? ""));
    $assignedTo = (int)($input["assigned_to"] ?? 0);
    $status = (string)($input["status"] ?? "todo");
    if ($groupId < 1 || $title === "" || mb_strlen($title) > 150 || !in_array($status, ["todo", "in_progress", "completed"], true)) {
        taskRespond(400, ["success" => false, "message" => "A valid group, task title, and status are required."]);
    }
    requireTaskGroup($conn, $groupId, $userId);
    if ($dueDate !== "" && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)) taskRespond(400, ["success" => false, "message" => "Enter a valid due date."]);
    if ($assignedTo > 0) {
        $member = $conn->prepare("SELECT gm.user_id FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ? AND gm.user_id = ? AND u.approval_status = 'approved'");
        $member->bind_param("ii", $groupId, $assignedTo);
        $member->execute();
        if (!$member->get_result()->fetch_assoc()) taskRespond(400, ["success" => false, "message" => "The assignee must be an approved group member."]);
    } else $assignedTo = 0;

    $stmt = $conn->prepare("INSERT INTO tasks (group_id, title, description, status, due_date, assigned_to) VALUES (?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, 0))");
    if (!$stmt) taskRespond(500, ["success" => false, "message" => "Could not prepare task creation."]);
    $stmt->bind_param("issssi", $groupId, $title, $description, $status, $dueDate, $assignedTo);
    if (!$stmt->execute()) taskRespond(500, ["success" => false, "message" => "Could not save the task."]);
    taskRespond(201, ["success" => true, "tasks" => listTasks($conn, $userId, $groupId)]);
}

if ($method === "PATCH") {
    $taskId = (int)($input["id"] ?? 0);
    $status = (string)($input["status"] ?? "");
    if ($taskId < 1 || !in_array($status, ["todo", "in_progress", "completed"], true)) taskRespond(400, ["success" => false, "message" => "Invalid task update."]);
    $stmt = $conn->prepare("UPDATE tasks t JOIN group_members gm ON gm.group_id = t.group_id AND gm.user_id = ? JOIN `groups` g ON g.id = t.group_id SET t.status = ? WHERE t.id = ? AND g.approval_status = 'approved'");
    $stmt->bind_param("isi", $userId, $status, $taskId);
    $stmt->execute();
    if ($stmt->affected_rows < 1) taskRespond(404, ["success" => false, "message" => "Task not found or status unchanged."]);
    taskRespond(200, ["success" => true]);
}

if ($method === "DELETE") {
    $taskId = (int)($_GET["id"] ?? $input["id"] ?? 0);
    $stmt = $conn->prepare("DELETE t FROM tasks t JOIN group_members gm ON gm.group_id = t.group_id AND gm.user_id = ? JOIN `groups` g ON g.id = t.group_id WHERE t.id = ? AND g.approval_status = 'approved'");
    $stmt->bind_param("ii", $userId, $taskId);
    $stmt->execute();
    if ($stmt->affected_rows < 1) taskRespond(404, ["success" => false, "message" => "Task not found."]);
    taskRespond(200, ["success" => true]);
}

taskRespond(405, ["success" => false, "message" => "Method not allowed."]);
