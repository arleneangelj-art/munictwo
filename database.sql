CREATE DATABASE IF NOT EXISTS mune_clinic
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE mune_clinic;

CREATE TABLE IF NOT EXISTS clinic_app_state (
  singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  payload JSON NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clinic_users (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  role VARCHAR(20) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  password_hash CHAR(64) NOT NULL,
  profile JSON NOT NULL
);

CREATE TABLE IF NOT EXISTS clinic_services (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL,
  duration SMALLINT UNSIGNED NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clinic_appointments (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  patient_id VARCHAR(100) NOT NULL,
  doctor_id VARCHAR(100) NULL,
  service_id VARCHAR(100) NOT NULL,
  appointment_date DATE NOT NULL,
  appointment_time TIME NOT NULL,
  status VARCHAR(20) NOT NULL,
  notes TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_appointments_date_time (appointment_date, appointment_time),
  INDEX idx_appointments_patient (patient_id),
  INDEX idx_appointments_doctor (doctor_id)
);

CREATE TABLE IF NOT EXISTS clinic_contact_inquiries (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  email VARCHAR(254) NOT NULL,
  interest VARCHAR(160) NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS clinic_media (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  file_name VARCHAR(255) NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  image_data LONGBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
