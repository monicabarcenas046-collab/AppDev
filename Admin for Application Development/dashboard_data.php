<?php
session_start();
header("Content-Type: application/json");

if (($_SESSION["user_role"] ?? "") !== "admin") {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Please sign in as an admin."]);
    exit;
}

$candidateDbPaths = [
    __DIR__ . "/db.php",
    __DIR__ . "/../Application Development/db.php",
    __DIR__ . "/../db.php"
];

$dbPath = null;
foreach ($candidateDbPaths as $path) {
    if (file_exists($path)) {
        $dbPath = $path;
        break;
    }
}

if ($dbPath === null) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Database configuration file not found."]);
    exit;
}

require_once $dbPath;

if (!isset($conn) || !($conn instanceof mysqli)) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Database connection is not initialized."]);
    exit;
}

$totalUsers = 0;
$totalGroups = 0;
$approvedGroups = 0;
$activities = [];

if ($res = $conn->query("SELECT COUNT(*) AS cnt FROM users")) {
    $row = $res->fetch_assoc();
    $totalUsers = (int)($row["cnt"] ?? 0);
}

if ($res = $conn->query("SELECT COUNT(*) AS cnt FROM `groups`")) {
    $row = $res->fetch_assoc();
    $totalGroups = (int)($row["cnt"] ?? 0);
}

$approvalColRes = $conn->query("SHOW COLUMNS FROM `groups` LIKE 'approval_status'");
if ($approvalColRes && $approvalColRes->num_rows > 0) {
    if ($res = $conn->query("SELECT COUNT(*) AS cnt FROM `groups` WHERE LOWER(approval_status) = 'approved'")) {
        $row = $res->fetch_assoc();
        $approvedGroups = (int)($row["cnt"] ?? 0);
    }
}

$logTableRes = $conn->query("SHOW TABLES LIKE 'activity_logs'");
if ($logTableRes && $logTableRes->num_rows > 0) {
    $logQuery = $conn->query("SELECT * FROM activity_logs ORDER BY id DESC LIMIT 6");
    if ($logQuery) {
        while ($log = $logQuery->fetch_assoc()) {
            $title = $log["action"] ?? $log["title"] ?? $log["description"] ?? "System activity";
            $createdAt = $log["created_at"] ?? $log["timestamp"] ?? "";
            $actor = $log["user_name"] ?? $log["actor"] ?? "";
            $detailParts = array_filter([$actor, $createdAt], fn($v) => $v !== null && $v !== "");
            $detail = $detailParts ? implode(" · ", $detailParts) : "Logged in database";

            $lowerTitle = strtolower((string)$title);
            $type = str_contains($lowerTitle, "group")
                ? "group"
                : (str_contains($lowerTitle, "deactivat") || str_contains($lowerTitle, "delete") || str_contains($lowerTitle, "reject")
                    ? "deactivated"
                    : "user");

            $activities[] = [
                "type" => $type,
                "title" => (string)$title,
                "detail" => (string)$detail
            ];
        }
    }
}

echo json_encode([
    "success" => true,
    "adminName" => $_SESSION["user_name"] ?? null,
    "totalUsers" => $totalUsers,
    "totalGroups" => $totalGroups,
    "approvedGroups" => $approvedGroups,
    "activities" => $activities
]);
