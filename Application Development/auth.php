<?php
session_start();
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
header("X-Content-Type-Options: nosniff");

require_once __DIR__ . "/db.php";

function authResponse(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function clearAuthSession(): void {
    $_SESSION = [];
    if (ini_get("session.use_cookies")) {
        $cookie = session_get_cookie_params();
        setcookie(session_name(), "", [
            "expires" => time() - 42000,
            "path" => $cookie["path"],
            "domain" => $cookie["domain"],
            "secure" => $cookie["secure"],
            "httponly" => $cookie["httponly"],
            "samesite" => $cookie["samesite"] ?? "Lax"
        ]);
    }
    session_destroy();
}

$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

if ($method === "GET") {
    if (($_GET["action"] ?? "") !== "session" || empty($_SESSION["user_id"])) {
        authResponse(401, ["success" => false, "message" => "Not signed in."]);
    }

    $stmt = $conn->prepare("SELECT id, full_name, email, role, approval_status FROM users WHERE id = ? LIMIT 1");
    if (!$stmt) authResponse(500, ["success" => false, "message" => "Could not check the signed-in account."]);
    $userId = (int)$_SESSION["user_id"];
    $stmt->bind_param("i", $userId);
    $stmt->execute();
    $user = $stmt->get_result()->fetch_assoc();

    if (!$user) {
        clearAuthSession();
        authResponse(401, ["success" => false, "message" => "This account is not approved for access."]);
    }
    if (!in_array($user["role"], ["student", "admin"], true)) {
        clearAuthSession();
        authResponse(403, ["success" => false, "message" => "This account does not have access."]);
    }
    if ($user["approval_status"] !== "approved") {
        clearAuthSession();
        authResponse(401, ["success" => false, "message" => "This account is not approved for access."]);
    }

    authResponse(200, [
        "success" => true,
        "user" => [
            "id" => (int)$user["id"],
            "fullName" => $user["full_name"],
            "email" => $user["email"],
            "role" => $user["role"]
        ]
    ]);
}

if ($method !== "POST") {
    authResponse(405, ["success" => false, "message" => "Method not allowed."]);
}

$rawInput = file_get_contents("php://input");
$input = json_decode($rawInput, true);
$input = is_array($input) ? $input : $_POST;
$action = strtolower(trim((string)($input["action"] ?? "login")));

if ($action === "logout") {
    clearAuthSession();
    authResponse(200, ["success" => true, "message" => "Signed out."]);
}

if ($action === "signup") {
    $fullName = preg_replace('/\s+/', ' ', trim((string)($input["full_name"] ?? $input["fullName"] ?? "")));
    $email = strtolower(trim((string)($input["email"] ?? "")));
    $password = (string)($input["password"] ?? "");

    if (mb_strlen($fullName) < 2 || mb_strlen($fullName) > 60 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        authResponse(400, ["success" => false, "message" => "Enter a valid name and email address."]);
    }
    $hasSpecialCharacter = preg_match('/[!@#$%^&*()_+\-=\[\]{};:"\\\\|,.<>\/?]/', $password) === 1;
    if (mb_strlen($password) !== 12 || !$hasSpecialCharacter) {
        authResponse(400, ["success" => false, "message" => "Password must be 12 characters and include at least one special character."]);
    }

    $check = $conn->prepare("SELECT id FROM users WHERE email = ? LIMIT 1");
    if (!$check) authResponse(500, ["success" => false, "message" => "Could not check that email address."]);
    $check->bind_param("s", $email);
    $check->execute();
    if ($check->get_result()->fetch_assoc()) {
        authResponse(409, ["success" => false, "message" => "An account with that email already exists."]);
    }

    $passwordHash = password_hash($password, PASSWORD_DEFAULT);
    $insert = $conn->prepare("INSERT INTO users (full_name, email, password_hash, role, approval_status) VALUES (?, ?, ?, 'student', 'pending')");
    if (!$insert) authResponse(500, ["success" => false, "message" => "Could not prepare account registration."]);
    $insert->bind_param("sss", $fullName, $email, $passwordHash);
    if (!$insert->execute()) {
        authResponse(500, ["success" => false, "message" => "Account registration failed. Please try again."]);
    }

    authResponse(201, [
        "success" => true,
        "message" => "Your account was submitted. An admin must approve it before you can sign in."
    ]);
}

if ($action !== "login") {
    authResponse(400, ["success" => false, "message" => "Unknown authentication action."]);
}

$identity = trim((string)($input["identity"] ?? $input["email"] ?? ""));
$password = (string)($input["password"] ?? "");
if ($identity === "" || $password === "") {
    authResponse(400, ["success" => false, "message" => "Enter your email and password."]);
}

$stmt = strpos($identity, "@") !== false
    ? $conn->prepare("SELECT id, full_name, email, password_hash, role, approval_status FROM users WHERE email = ? LIMIT 1")
    : $conn->prepare("SELECT id, full_name, email, password_hash, role, approval_status FROM users WHERE LOWER(full_name) = LOWER(?) LIMIT 1");
if (!$stmt) authResponse(500, ["success" => false, "message" => "Could not check the account."]);
$stmt->bind_param("s", $identity);
$stmt->execute();
$user = $stmt->get_result()->fetch_assoc();

if (!$user || !password_verify($password, $user["password_hash"])) {
    authResponse(401, ["success" => false, "message" => "Email or password is incorrect."]);
}
if (!in_array($user["role"], ["student", "admin"], true)) {
authResponse(403, ["success" => false, "message" => "This account does not have access."]);
}
if ($user["role"] === "student" && $user["approval_status"] === "pending") {
    authResponse(403, ["success" => false, "message" => "Your account is waiting for admin approval."]);
}
if ($user["approval_status"] !== "approved") {
authResponse(403, ["success" => false, "message" => "This account is not approved for access."]);
}

session_regenerate_id(true);
$_SESSION["user_id"] = (int)$user["id"];
$_SESSION["user_name"] = $user["full_name"];
$_SESSION["user_email"] = $user["email"];
$_SESSION["user_role"] = $user["role"];

authResponse(200, [
    "success" => true,
    "message" => "Login successful.",
    "user" => [
        "id" => (int)$user["id"],
        "name" => $user["full_name"],
        "fullName" => $user["full_name"],
        "email" => $user["email"],
        "role" => $user["role"]
    ]
]);
