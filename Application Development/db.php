<?php
$host = "127.0.0.1";
$user = "root";
$pass = "";
$dbname = "ka_groupo_db";

$conn = new mysqli($host, $user, $pass, $dbname);

if ($conn->connect_error) {
    die("Database connection failed: " . $conn->connect_error);
}

$conn->set_charset("utf8mb4");