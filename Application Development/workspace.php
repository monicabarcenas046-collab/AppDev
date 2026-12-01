<?php
session_start();
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
require_once __DIR__ . "/db.php";
require_once __DIR__ . "/require_approved_student.php";
$userId = requireApprovedStudentSession($conn);
$userName = $_SESSION["user_name"] ?? $_SESSION["user_email"] ?? "Member";
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";
$input = json_decode(file_get_contents("php://input"), true);
$input = is_array($input) ? $input : [];

function workspaceRespond(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function workspaceGroupAccess(mysqli $conn, int $groupId, int $userId): void {
    $stmt = $conn->prepare("SELECT g.id FROM `groups` g JOIN group_members gm ON gm.group_id = g.id WHERE g.id = ? AND gm.user_id = ? AND g.approval_status = 'approved' LIMIT 1");
    if (!$stmt) workspaceRespond(500, ["success" => false, "message" => "Could not verify group access."]);
    $stmt->bind_param("ii", $groupId, $userId);
    $stmt->execute();
    if (!$stmt->get_result()->fetch_assoc()) workspaceRespond(403, ["success" => false, "message" => "You do not have access to this group."]);
}

function workspaceLog(mysqli $conn, int $groupId, string $text): void {
    $stmt = $conn->prepare("INSERT INTO activity_logs (group_id, description) VALUES (?, ?)");
    if ($stmt) {
        $stmt->bind_param("is", $groupId, $text);
        $stmt->execute();
    }
}

if ($method === "GET") {
    $groupId = (int)($_GET["group_id"] ?? 0);
    if (!$groupId) workspaceRespond(400, ["success" => false, "message" => "group_id is required."]);
    workspaceGroupAccess($conn, $groupId, $userId);

    $announcements = [];
    $stmt = $conn->prepare("SELECT a.id, a.message AS text, COALESCE(u.full_name, 'A member') AS author, DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i') AS time FROM announcements a LEFT JOIN users u ON u.id = a.user_id WHERE a.group_id = ? ORDER BY a.id ASC");
    $stmt->bind_param("i", $groupId); $stmt->execute();
    $res = $stmt->get_result(); while ($row = $res->fetch_assoc()) $announcements[] = $row;

    $links = [];
    $stmt = $conn->prepare("SELECT id, title, url FROM shared_links WHERE group_id = ? ORDER BY id ASC");
    $stmt->bind_param("i", $groupId); $stmt->execute();
    $res = $stmt->get_result(); while ($row = $res->fetch_assoc()) $links[] = $row;

    $activities = [];
    $stmt = $conn->prepare("SELECT id, description AS text, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS time FROM activity_logs WHERE group_id = ? ORDER BY id DESC LIMIT 100");
    $stmt->bind_param("i", $groupId); $stmt->execute();
    $res = $stmt->get_result(); while ($row = $res->fetch_assoc()) $activities[] = $row;
    workspaceRespond(200, ["success" => true, "announcements" => array_reverse($announcements), "links" => array_reverse($links), "activities" => array_reverse($activities)]);
}

if ($method === "POST") {
    $type = (string)($input["type"] ?? "");
    $groupId = (int)($input["group_id"] ?? 0);
    if (!$groupId) workspaceRespond(400, ["success" => false, "message" => "group_id is required."]);
    workspaceGroupAccess($conn, $groupId, $userId);

    if ($type === "import_legacy") {
        $counts = ["announcements" => 0, "links" => 0, "activities" => 0];
        foreach (($input["announcements"] ?? []) as $item) {
            $text = trim((string)($item["text"] ?? ""));
            if ($text === "") continue;
            $stmt = $conn->prepare("INSERT INTO announcements (group_id, user_id, message) VALUES (?, ?, ?)");
            $stmt->bind_param("iis", $groupId, $userId, $text);
            if ($stmt->execute()) $counts["announcements"]++;
        }
        foreach (($input["links"] ?? []) as $item) {
            $title = trim((string)($item["title"] ?? "")); $url = trim((string)($item["url"] ?? ""));
            if ($title === "" || !filter_var($url, FILTER_VALIDATE_URL)) continue;
            $stmt = $conn->prepare("INSERT INTO shared_links (group_id, user_id, title, url) VALUES (?, ?, ?, ?)");
            $stmt->bind_param("iiss", $groupId, $userId, $title, $url);
            if ($stmt->execute()) $counts["links"]++;
        }
        foreach (($input["activities"] ?? []) as $item) {
            $text = trim((string)($item["text"] ?? ""));
            if ($text === "") continue;
            workspaceLog($conn, $groupId, $text);
            $counts["activities"]++;
        }
        workspaceRespond(200, ["success" => true, "imported" => $counts]);
    }

    if ($type === "announcement") {
        $text = trim((string)($input["text"] ?? ""));
        if (mb_strlen($text) < 3 || mb_strlen($text) > 5000) workspaceRespond(400, ["success" => false, "message" => "Announcement must be 3–5000 characters."]);
        $stmt = $conn->prepare("INSERT INTO announcements (group_id, user_id, message) VALUES (?, ?, ?)");
        $stmt->bind_param("iis", $groupId, $userId, $text);
        if (!$stmt->execute()) workspaceRespond(500, ["success" => false, "message" => "Could not save announcement."]);
        $newId = $conn->insert_id;
        workspaceLog($conn, $groupId, $userName . " posted an announcement.");
        workspaceRespond(201, ["success" => true, "item" => ["id" => $newId, "text" => $text, "author" => $userName, "time" => date("Y-m-d H:i")] ]);
    }

    if ($type === "link") {
        $title = trim((string)($input["title"] ?? "")); $url = trim((string)($input["url"] ?? ""));
        if ($title === "" || mb_strlen($title) > 150 || !filter_var($url, FILTER_VALIDATE_URL) || !in_array(parse_url($url, PHP_URL_SCHEME), ["http", "https"], true)) workspaceRespond(400, ["success" => false, "message" => "Enter a title and valid http or https URL."]);
        $stmt = $conn->prepare("INSERT INTO shared_links (group_id, user_id, title, url) VALUES (?, ?, ?, ?)");
        $stmt->bind_param("iiss", $groupId, $userId, $title, $url);
        if (!$stmt->execute()) workspaceRespond(500, ["success" => false, "message" => "Could not save resource link."]);
        $newId = $conn->insert_id;
        workspaceLog($conn, $groupId, $userName . " shared a resource link: " . $title);
        workspaceRespond(201, ["success" => true, "item" => ["id" => $newId, "title" => $title, "url" => $url]]);
    }
    if ($type === "activity") {
        $text = trim((string)($input["text"] ?? ""));
        if ($text !== "") workspaceLog($conn, $groupId, mb_substr($text, 0, 255));
        workspaceRespond(200, ["success" => true]);
    }
    workspaceRespond(400, ["success" => false, "message" => "Unknown workspace item type."]);
}

if ($method === "DELETE") {
    $type = (string)($_GET["type"] ?? $input["type"] ?? "");
    $id = (int)($_GET["id"] ?? $input["id"] ?? 0);
    $groupId = (int)($_GET["group_id"] ?? $input["group_id"] ?? 0);
    if (!$id || !$groupId || !in_array($type, ["announcement", "link"], true)) workspaceRespond(400, ["success" => false, "message" => "Valid item type, ID, and group are required."]);
    workspaceGroupAccess($conn, $groupId, $userId);
    $table = $type === "announcement" ? "announcements" : "shared_links";
    $stmt = $conn->prepare("DELETE FROM {$table} WHERE id = ? AND group_id = ?");
    $stmt->bind_param("ii", $id, $groupId); $stmt->execute();
    if ($stmt->affected_rows < 1) workspaceRespond(404, ["success" => false, "message" => "Workspace item not found."]);
    workspaceLog($conn, $groupId, $userName . " deleted a " . $type . ".");
    workspaceRespond(200, ["success" => true]);
}

workspaceRespond(405, ["success" => false, "message" => "Method not allowed."]);
