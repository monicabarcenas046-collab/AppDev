<?php
session_start();
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");

if (($_SESSION["user_role"] ?? "") !== "student" || empty($_SESSION["user_id"])) {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Sign in with an approved student account."]);
    exit;
}

require_once __DIR__ . "/db.php";
$stmt = $conn->prepare("SELECT id, full_name, email FROM users WHERE role = 'student' AND approval_status = 'approved' ORDER BY full_name");
if (!$stmt || !$stmt->execute()) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Could not load approved users."]);
    exit;
}

$users = [];
$result = $stmt->get_result();
while ($row = $result->fetch_assoc()) {
    $users[] = [
        "id" => (int)$row["id"],
        "fullName" => $row["full_name"],
        "email" => $row["email"]
    ];
}

echo json_encode(["success" => true, "users" => $users], JSON_UNESCAPED_UNICODE);
