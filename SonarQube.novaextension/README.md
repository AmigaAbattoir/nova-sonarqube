# SonarQube for Nova

A simple Panic Nova extension that integrates with SonarQube to flag code issues in files you have open.

## Features

- **Issues** - Shows issues from SonarQube projects for opened files

- **Sequre Token Storage** - Stores your SonarQube access token in the macOS Keychain for ease and security

## Current Limitations

- **Open Files Only** - Right now, it only checks open file for issues. (Full project analysis is not yet implemented).

## Requirements

- A running SonarQube server (local or remote)

- A value SonarQube token

- A ".scannerwork" folder in your workspace's root

  The .scannerwork folder is generated when you run the SonarQube Scanner on your project. This extension reads that folder to configure how to communicate with the server.

## Roadmap

- Support for displaying issues within the entire workspace

- Possibly sidebar with more options to rescan, bulk set issues, or show more info
