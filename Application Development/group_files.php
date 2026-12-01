<?php
session_start();
require_once __DIR__ . "/db.php";
require_once __DIR__ . "/require_approved_student.php";
$userId = requireApprovedStudentSession($conn);
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";
$groupId = (int)($_GET["group_id"] ?? $_POST["group_id"] ?? 0);

function fileJson(int $status, array $data): never {
    http_response_code($status);
    header("Content-Type: application/json; charset=utf-8");
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fileGroupAccess(mysqli $conn, int $groupId, int $userId): void {
    $stmt = $conn->prepare("SELECT g.id FROM `groups` g JOIN group_members gm ON gm.group_id = g.id WHERE g.id = ? AND gm.user_id = ? AND g.approval_status = 'approved' LIMIT 1");
    if (!$stmt) fileJson(500, ["success" => false, "message" => "Could not verify group access."]);
    $stmt->bind_param("ii", $groupId, $userId); $stmt->execute();
    if (!$stmt->get_result()->fetch_assoc()) fileJson(403, ["success" => false, "message" => "You do not have access to this group."]);
}

if (!$groupId && $method !== "GET") fileJson(400, ["success" => false, "message" => "Group is required."]);
if ($groupId) fileGroupAccess($conn, $groupId, $userId);

if ($method === "GET" && isset($_GET["download"])) {
    $fileId = (int)$_GET["download"];
    $stmt = $conn->prepare("SELECT file_name, file_path FROM group_files WHERE id = ? AND group_id = ? AND approval_status = 'approved'");
    $stmt->bind_param("ii", $fileId, $groupId); $stmt->execute();
    $file = $stmt->get_result()->fetch_assoc();
    $absolute = $file ? realpath(__DIR__ . "/" . $file["file_path"]) : false;
    $base = realpath(__DIR__ . "/uploads/groups");
    if (!$file || !$absolute || !$base || strpos($absolute, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($absolute)) {
        http_response_code(404); exit("File not found.");
    }
    header("Content-Type: application/octet-stream");
    header("Content-Length: " . filesize($absolute));
    header("X-Content-Type-Options: nosniff");
    header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($file["file_name"]));
    readfile($absolute); exit;
}

if ($method === "GET") {
    $stmt = $conn->prepare("SELECT id, file_name AS name, size_bytes AS size, DATE_FORMAT(uploaded_at, '%Y-%m-%d %H:%i') AS uploadedAt, user_id AS ownerId FROM group_files WHERE group_id = ? AND approval_status = 'approved' ORDER BY id DESC");
    $stmt->bind_param("i", $groupId); $stmt->execute();
    $files = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
    fileJson(200, ["success" => true, "files" => $files]);
}

if ($method === "POST") {
    if (empty($_FILES["files"]) || !isset($_FILES["files"]["name"])) fileJson(400, ["success" => false, "message" => "Choose at least one file."]);
    $names = is_array($_FILES["files"]["name"]) ? $_FILES["files"]["name"] : [$_FILES["files"]["name"]];
    $tmpNames = is_array($_FILES["files"]["tmp_name"]) ? $_FILES["files"]["tmp_name"] : [$_FILES["files"]["tmp_name"]];
    $sizes = is_array($_FILES["files"]["size"]) ? $_FILES["files"]["size"] : [$_FILES["files"]["size"]];
    $errors = is_array($_FILES["files"]["error"]) ? $_FILES["files"]["error"] : [$_FILES["files"]["error"]];
    $directory = __DIR__ . "/uploads/groups";
    if (!is_dir($directory) && !mkdir($directory, 0750, true)) fileJson(500, ["success" => false, "message" => "Could not create file storage folder."]);
    if (!is_file($directory . DIRECTORY_SEPARATOR . ".htaccess")) {
        file_put_contents($directory . DIRECTORY_SEPARATOR . ".htaccess", "Require all denied\n");
    }
    $saved = [];
    foreach ($names as $index => $originalName) {
        $size = (int)($sizes[$index] ?? 0);
        if (($errors[$index] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || $size < 1 || $size > 10 * 1024 * 1024) fileJson(400, ["success" => false, "message" => "Each file must upload successfully and be no larger than 10 MB."]);
        $safeName = trim(str_replace(["\\", "/", "\0"], "_", basename((string)$originalName)));
        if ($safeName === "") $safeName = "download";
        $storedName = bin2hex(random_bytes(18));
        $relativePath = "uploads/groups/" . $storedName;
        if (!move_uploaded_file($tmpNames[$index], $directory . DIRECTORY_SEPARATOR . $storedName)) fileJson(500, ["success" => false, "message" => "Could not store uploaded file."]);
        $stmt = $conn->prepare("INSERT INTO group_files (group_id, user_id, file_name, file_path, size_bytes, approval_status) VALUES (?, ?, ?, ?, ?, 'approved')");
        if (!$stmt) { @unlink($directory . DIRECTORY_SEPARATOR . $storedName); fileJson(500, ["success" => false, "message" => "Could not save uploaded file details."]); }
        $stmt->bind_param("iissi", $groupId, $userId, $safeName, $relativePath, $size);
        if (!$stmt->execute()) { @unlink($directory . DIRECTORY_SEPARATOR . $storedName); fileJson(500, ["success" => false, "message" => "Could not save uploaded file details."]); }
        $saved[] = (int)$conn->insert_id;
    }
    fileJson(201, ["success" => true, "ids" => $saved]);
}

if ($method === "DELETE") {
    $fileId = (int)($_GET["id"] ?? 0);
    $stmt = $conn->prepare("SELECT file_path FROM group_files WHERE id = ? AND group_id = ? AND user_id = ?");
    $stmt->bind_param("iii", $fileId, $groupId, $userId); $stmt->execute();
    $file = $stmt->get_result()->fetch_assoc();
    if (!$file) fileJson(404, ["success" => false, "message" => "File not found or you did not upload it."]);
    $delete = $conn->prepare("DELETE FROM group_files WHERE id = ? AND group_id = ? AND user_id = ?");
    $delete->bind_param("iii", $fileId, $groupId, $userId); $delete->execute();
    $absolute = realpath(__DIR__ . "/" . $file["file_path"]);
    $base = realpath(__DIR__ . "/uploads/groups");
    if ($absolute && $base && strpos($absolute, $base . DIRECTORY_SEPARATOR) === 0 && is_file($absolute)) @unlink($absolute);
    fileJson(200, ["success" => true]);
}

fileJson(405, ["success" => false, "message" => "Method not allowed."]);
