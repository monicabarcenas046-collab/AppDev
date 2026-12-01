<?php
session_start();
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
header("X-Content-Type-Options: nosniff");

function loginFailure(string $message, int $status = 400): never {
    http_response_code($status);
    $safeMessage = htmlspecialchars($message, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8");
    echo "<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>";
    echo "<title>Admin sign-in</title><body style='font:16px Arial,sans-serif;background:#f7f3fc;color:#30243a;padding:3rem'>";
    echo "<main style='max-width:520px;margin:auto;background:#fff;padding:2rem;border-radius:16px'><h1 style='color:#5b21b6'>Admin sign-in failed</h1><p>{$safeMessage}</p>";
    echo "<p><a href='AdminLogin.html'>Return to Admin Login</a></p></main></body></html>";
    exit;
}

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    header("Location: AdminLogin.html", true, 303);
    exit;
}

$email = trim((string)($_POST["email"] ?? ""));
$password = (string)($_POST["password"] ?? "");
if ($email === "" || $password === "") {
    loginFailure("Enter your email address and password.");
}

$dbPath = __DIR__ . "/../Application Development/db.php";
if (!is_file($dbPath)) {
    loginFailure("The database configuration file could not be found.", 500);
}
require_once $dbPath;

$stmt = $conn->prepare("SELECT id, full_name, email, password_hash, role, approval_status FROM users WHERE email = ? LIMIT 1");
if (!$stmt) {
    loginFailure("The admin account could not be checked. Please try again.", 500);
}
$stmt->bind_param("s", $email);
$stmt->execute();
$user = $stmt->get_result()->fetch_assoc();

if (!$user || !password_verify($password, $user["password_hash"])) {
    loginFailure("The email or password is incorrect.", 401);
}
if (($user["role"] ?? "") !== "admin") {
    loginFailure("This account does not have admin privileges.", 403);
}
if (($user["approval_status"] ?? "approved") !== "approved") {
    loginFailure("This admin account is not approved yet.", 403);
}

session_regenerate_id(true);
$_SESSION["user_id"] = $user["id"];
$_SESSION["user_name"] = $user["full_name"];
$_SESSION["user_email"] = $user["email"];
$_SESSION["user_role"] = $user["role"];

header("Location: AdminDashboard.html", true, 303);
exit;
