<?php
session_start();
header("Content-Type: application/json; charset=utf-8");

if (($_SESSION["user_role"] ?? "") !== "admin") {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Please sign in as an admin."]);
    exit;
}

$dbPath = __DIR__ . "/../Application Development/db.php";
if (!is_file($dbPath)) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Database configuration file not found."]);
    exit;
}
require_once $dbPath;

$type = $_GET["type"] ?? "";
$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

if ($method === "POST") {
    $input = json_decode(file_get_contents("php://input"), true);
    $input = is_array($input) ? $input : [];
    $action = $input["action"] ?? "";
    $id = filter_var($input["id"] ?? null, FILTER_VALIDATE_INT);
    $status = $input["status"] ?? "";

    if ($action !== "set_approval" || !$id || !in_array($status, ["approved", "rejected"], true)) {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Invalid approval request."]);
        exit;
    }

    if ($type === "users") {
        // Admin accounts cannot be changed from the user approval screen.
        $stmt = $conn->prepare("UPDATE users SET approval_status = ? WHERE id = ? AND role = 'student'");
    } elseif ($type === "groups") {
        $stmt = $conn->prepare("UPDATE `groups` SET approval_status = ? WHERE id = ?");
    } else {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Unknown record type."]);
        exit;
    }

    if (!$stmt) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Could not prepare the approval update."]);
        exit;
    }
    $stmt->bind_param("si", $status, $id);
    if (!$stmt->execute() || $stmt->affected_rows < 1) {
        http_response_code(404);
        echo json_encode(["success" => false, "message" => "Record not found, or its status is already set."]);
        exit;
    }

    echo json_encode(["success" => true, "message" => "Approval status updated."]);
    exit;
}

if ($method !== "GET") {
    http_response_code(405);
    echo json_encode(["success" => false, "message" => "Method not allowed."]);
    exit;
}

if ($type === "users") {
    $result = $conn->query("SELECT id, full_name, email, role, approval_status, created_at FROM users ORDER BY id DESC");
} elseif ($type === "groups") {
    $result = $conn->query("SELECT id, name, description, approval_status, created_at FROM `groups` ORDER BY id DESC");
} else {
    http_response_code(400);
    echo json_encode(["success" => false, "message" => "Unknown record type."]);
    exit;
}

if (!$result) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Unable to load admin records."]);
    exit;
}

echo json_encode(["success" => true, "records" => $result->fetch_all(MYSQLI_ASSOC)]);
