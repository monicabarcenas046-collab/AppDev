<?php
session_start();
header("Content-Type: application/json");

require_once "db.php";

if (!isset($_SESSION["user_id"])) {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Not logged in."]);
    exit;
}

$userId = (int) $_SESSION["user_id"];
$activeGroups = 0;
$tasksDueSoon = 0;
$completedTasks = 0;

// Count active groups for this user
$groupStmt = $conn->prepare("SELECT COUNT(*) AS total FROM groups WHERE created_by = ?");
if ($groupStmt) {
    $groupStmt->bind_param("i", $userId);
    $groupStmt->execute();
    $groupRes = $groupStmt->get_result()->fetch_assoc();
    $activeGroups = (int) ($groupRes["total"] ?? 0);
}

// Count completed tasks and tasks due soon (not completed, due within 7 days)
$taskStmt = $conn->prepare(
    "SELECT
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
        SUM(CASE WHEN status != 'completed' AND due_date IS NOT NULL AND due_date != '' AND due_date <= DATE_ADD(CURDATE(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS due_soon_count
     FROM tasks
     WHERE user_id = ?"
);
if ($taskStmt) {
    $taskStmt->bind_param("i", $userId);
    $taskStmt->execute();
    $taskRes = $taskStmt->get_result()->fetch_assoc();
    $completedTasks = (int) ($taskRes["completed_count"] ?? 0);
    $tasksDueSoon = (int) ($taskRes["due_soon_count"] ?? 0);
}

echo json_encode([
    "success" => true,
    "stats" => [
        "activeGroups" => $activeGroups,
        "tasksDueSoon" => $tasksDueSoon,
        "completedTasks" => $completedTasks
    ]
]);