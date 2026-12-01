<?php
declare(strict_types=1);

header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
header("X-Content-Type-Options: nosniff");

require_once __DIR__ . "/db.php";

function resetResponse(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER["REQUEST_METHOD"] ?? "GET") !== "POST") {
    resetResponse(405, ["success" => false, "message" => "Method not allowed."]);
}

$input = json_decode((string)file_get_contents("php://input"), true);
if (!is_array($input)) $input = $_POST;
$action = strtolower(trim((string)($input["action"] ?? "")));

if ($action === "request") {
    $email = strtolower(trim((string)($input["email"] ?? "")));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
        resetResponse(400, ["success" => false, "message" => "Enter a valid email address."]);
    }

    // Return the same response whether an account exists or not.
    $genericMessage = "If an approved student account uses that email, a reset link will arrive shortly.";
    $lookup = $conn->prepare("SELECT id, full_name, email FROM users WHERE email = ? AND role = 'student' AND approval_status = 'approved' LIMIT 1");
    if (!$lookup) resetResponse(500, ["success" => false, "message" => "Could not process the request. Please try again."]);
    $lookup->bind_param("s", $email);
    $lookup->execute();
    $user = $lookup->get_result()->fetch_assoc();
    if (!$user) resetResponse(200, ["success" => true, "message" => $genericMessage]);

    $rate = $conn->prepare("SELECT COUNT(*) AS request_count FROM password_resets WHERE user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)");
    if (!$rate) resetResponse(500, ["success" => false, "message" => "Could not process the request. Please try again."]);
    $userId = (int)$user["id"];
    $rate->bind_param("i", $userId);
    $rate->execute();
    $requestCount = (int)($rate->get_result()->fetch_assoc()["request_count"] ?? 0);
    if ($requestCount >= 3) resetResponse(200, ["success" => true, "message" => $genericMessage]);

    $token = bin2hex(random_bytes(32));
    $tokenHash = hash("sha256", $token);
    $insert = $conn->prepare("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))");
    if (!$insert) resetResponse(500, ["success" => false, "message" => "Could not process the request. Please try again."]);
    $insert->bind_param("is", $userId, $tokenHash);
    if (!$insert->execute()) {
        error_log("Password reset token could not be stored.");
        resetResponse(500, ["success" => false, "message" => "Could not process the request. Please try again."]);
    }

    try {
        require_once __DIR__ . "/vendor/autoload.php";
        $mailConfig = require "D:/XAMPP/private/mail_config.php";
        if (!is_array($mailConfig)) throw new RuntimeException("Mail configuration is invalid.");

        $resetUrl = "http://localhost/Application%20Development/ResetPassword.html?token=" . rawurlencode($token);
        $safeName = htmlspecialchars((string)$user["full_name"], ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8");
        $safeUrl = htmlspecialchars($resetUrl, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8");
        $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
        $mail->isSMTP();
        $mail->Host = (string)$mailConfig["host"];
        $mail->SMTPAuth = true;
        $mail->Username = (string)$mailConfig["username"];
        $mail->Password = (string)$mailConfig["password"];
        $mail->SMTPSecure = \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
        $mail->Port = (int)$mailConfig["port"];
        $mail->CharSet = "UTF-8";
        $mail->setFrom((string)$mailConfig["from_email"], (string)$mailConfig["from_name"]);
        $mail->addAddress((string)$user["email"], (string)$user["full_name"]);
        $mail->isHTML(true);
        $mail->Subject = "Reset your ka-GROUPO password";
        $mail->Body = "<p>Hi {$safeName},</p><p>Use the link below to choose a new password. This link expires in 30 minutes and can only be used once.</p><p><a href=\"{$safeUrl}\">Reset my password</a></p><p>If you did not request this, you can ignore this email.</p>";
        $mail->AltBody = "Hi " . (string)$user["full_name"] . ",\n\nReset your ka-GROUPO password using this link (expires in 30 minutes):\n{$resetUrl}\n\nIf you did not request this, ignore this email.";
        $mail->send();
    } catch (Throwable $error) {
        $invalidate = $conn->prepare("UPDATE password_resets SET used_at = NOW() WHERE token_hash = ?");
        if ($invalidate) {
            $invalidate->bind_param("s", $tokenHash);
            $invalidate->execute();
        }
        error_log("Password reset email could not be sent: " . $error->getMessage());
        // Keep account existence private even if SMTP is unavailable.
    }

    resetResponse(200, ["success" => true, "message" => $genericMessage]);
}

if ($action === "reset") {
    $token = trim((string)($input["token"] ?? ""));
    $password = (string)($input["password"] ?? "");
    $hasSpecialCharacter = preg_match('/[!@#$%^&*()_+\-=\[\]{};:"\\\\|,.<>\/?]/', $password) === 1;
    if (!preg_match('/^[a-f0-9]{64}$/i', $token)) {
        resetResponse(400, ["success" => false, "message" => "This reset link is invalid or expired. Request a new one."]);
    }
    if (mb_strlen($password) !== 12 || !$hasSpecialCharacter) {
        resetResponse(400, ["success" => false, "message" => "Password must be 12 characters and include a special character."]);
    }

    $tokenHash = hash("sha256", $token);
    try {
        $conn->begin_transaction();
        $find = $conn->prepare("SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1 FOR UPDATE");
        if (!$find) throw new RuntimeException("Could not prepare reset lookup.");
        $find->bind_param("s", $tokenHash);
        $find->execute();
        $reset = $find->get_result()->fetch_assoc();
        if (!$reset) {
            $conn->rollback();
            resetResponse(400, ["success" => false, "message" => "This reset link is invalid or expired. Request a new one."]);
        }

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);
        $userId = (int)$reset["user_id"];
        $updateUser = $conn->prepare("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'student'");
        if (!$updateUser) throw new RuntimeException("Could not prepare password update.");
        $updateUser->bind_param("si", $passwordHash, $userId);
        if (!$updateUser->execute() || $updateUser->affected_rows !== 1) throw new RuntimeException("Password update failed.");

        $consume = $conn->prepare("UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL");
        if (!$consume) throw new RuntimeException("Could not prepare token consumption.");
        $consume->bind_param("i", $userId);
        if (!$consume->execute()) throw new RuntimeException("Could not consume reset token.");
        $conn->commit();
        resetResponse(200, ["success" => true, "message" => "Your password was updated. You can now log in."]);
    } catch (Throwable $error) {
        try { $conn->rollback(); } catch (Throwable $ignored) {}
        error_log("Password reset failed: " . $error->getMessage());
        resetResponse(500, ["success" => false, "message" => "Could not update the password. Please request a new reset link."]);
    }
}

resetResponse(400, ["success" => false, "message" => "Unknown password reset action."]);
