<?php
session_start();
header("Content-Type: application/json");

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

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);
    echo json_encode(["success" => false, "message" => "Method not allowed."]);
    exit;
}

$rawInput = file_get_contents("php://input");
$jsonInput = json_decode($rawInput, true);
if (!is_array($jsonInput)) {
    $jsonInput = [];
}

$action = strtolower(trim($jsonInput["action"] ?? $_POST["action"] ?? "login"));

if ($action === "register" || $action === "signup") {
    $fullName = trim($jsonInput["full_name"] ?? $jsonInput["fullName"] ?? $_POST["full_name"] ?? $_POST["fullName"] ?? "");
    $email = trim($jsonInput["email"] ?? $_POST["email"] ?? "");
    $password = $jsonInput["password"] ?? $_POST["password"] ?? "";

    if ($fullName === "" || $email === "" || $password === "") {
        http_response_code(400);
        echo json_encode(["success" => false, "message" => "Full name, email, and password are required."]);
        exit;
    }

    $checkStmt = $conn->prepare("SELECT id FROM users WHERE email = ? LIMIT 1");
    if (!$checkStmt) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Database query preparation failed."]);
        exit;
    }
    $checkStmt->bind_param("s", $email);
    $checkStmt->execute();
    if ($checkStmt->get_result()->fetch_assoc()) {
        http_response_code(409);
        echo json_encode(["success" => false, "message" => "An account with that email already exists."]);
        exit;
    }

    $passwordHash = password_hash($password, PASSWORD_DEFAULT);
    $insertStmt = $conn->prepare(
        "INSERT INTO users (full_name, email, password_hash, role, approval_status)
         VALUES (?, ?, ?, 'admin', 'approved')"
    );
    if (!$insertStmt) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Failed to prepare admin account creation."]);
        exit;
    }
    $insertStmt->bind_param("sss", $fullName, $email, $passwordHash);
    if (!$insertStmt->execute()) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => "Failed to create admin account."]);
        exit;
    }

    $newId = $conn->insert_id;
    $_SESSION["user_id"] = $newId;
    $_SESSION["user_name"] = $fullName;
    $_SESSION["user_email"] = $email;
    $_SESSION["user_role"] = "admin";

    echo json_encode([
        "success" => true,
        "message" => "Admin account created successfully.",
        "user" => [
            "id" => $newId,
            "fullName" => $fullName,
            "email" => $email,
            "role" => "admin"
        ]
    ]);
    exit;
}

$loginIdentifier = trim($jsonInput["email"] ?? $jsonInput["username"] ?? $_POST["email"] ?? $_POST["username"] ?? "");
$password = $jsonInput["password"] ?? $_POST["password"] ?? "";

if ($loginIdentifier === "" || $password === "") {
    http_response_code(400);
    echo json_encode(["success" => false, "message" => "Please enter your admin email/name and password."]);
    exit;
}

$stmt = $conn->prepare(
    "SELECT id, full_name, email, password_hash, role, approval_status
     FROM users
     WHERE email = ? OR full_name = ?
     LIMIT 1"
);
if (!$stmt) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => "Database query preparation failed."]);
    exit;
}

$stmt->bind_param("ss", $loginIdentifier, $loginIdentifier);
$stmt->execute();
$user = $stmt->get_result()->fetch_assoc();

if (!$user || !password_verify($password, $user["password_hash"])) {
    http_response_code(401);
    echo json_encode(["success" => false, "message" => "Invalid admin credentials."]);
    exit;
}

if (($user["role"] ?? "") !== "admin") {
    http_response_code(403);
    echo json_encode(["success" => false, "message" => "This account does not have admin privileges."]);
    exit;
}

if (($user["approval_status"] ?? "approved") !== "approved") {
    http_response_code(403);
    echo json_encode(["success" => false, "message" => "Admin account is not approved."]);
    exit;
}

$_SESSION["user_id"] = $user["id"];
$_SESSION["user_name"] = $user["full_name"];
$_SESSION["user_email"] = $user["email"];
$_SESSION["user_role"] = $user["role"];

echo json_encode([
    "success" => true,
    "message" => "Admin login successful.",
    "user" => [
        "id" => $user["id"],
        "fullName" => $user["full_name"],
        "email" => $user["email"],
        "role" => $user["role"]
    ]
]);