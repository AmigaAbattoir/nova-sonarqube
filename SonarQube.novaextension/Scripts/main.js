const { showNotification, getStringOfFile, consoleLogObject, isWorkspace, getWorkspaceOrGlobalConfig } = require("./nova-utils.js");


var sqConfig = {};
var sqScanEnabled = false;

exports.activate = function() {
	console.log(" [== SonarQube Extension Activated ==]");
}

exports.deactivate = function() {
	console.log(" [== SonarQube Extension Deactivated ==]");
	// Clean up state before the extension is deactivated
}

exports.doSonarQubeScan = function() {
	console.log("doSonarQubeScan()...")
	// var sqSonarScanner = "~/Downloads/sonar-scanner-7.0.2.4839-macosx-aarch64/bin/sonar-scanner";
	// const process = new Process(sqSonarScanner, {
	// 	args: [ '-Dsonar.projectKey="' + sqProjectKeymyproject + '"' ],
	// 	cwd: nova.workspace.path
	// });
	// process.start();
}

exports.restartSonarQube = function() {
	sonarqube.dispose();
	sonarqube = nova.assistants.registerIssueAssistant("*", new SonarQubeIssuesProvider());
}

class SonarQubeIssuesProvider {
	constructor() {
		console.log(" [== SonarQube Constructor ==]");

		// ---- Setup to watch configs for changes and restart if needed ----
		nova.workspace.config.onDidChange("sonarqube.enabled", function() {
			exports.restartSonarQube();
		});

		nova.workspace.config.onDidChange("sonarqube.projectToken", function() {
			exports.restartSonarQube();
		});

		var enabled = getWorkspaceOrGlobalConfig("sonarqube.enabled");
		console.log("ENABLED: ",enabled)
		if(enabled) {
			// Look for the `.scannerwork` folder, and then activate!
			if(nova.fs.access(nova.workspace.path+"/.scannerwork", nova.fs.constants.F_OK)) {
				if(nova.fs.access(nova.workspace.path+"/.scannerwork/report-task.txt", nova.fs.constants.F_OK)) {
					let configFile = getStringOfFile(nova.workspace.path+"/.scannerwork/report-task.txt");
					let lines = configFile.split(/\r?\n/);
					sqConfig = {};

					for(var line of lines) {
						if(line.trim()!="") {
							const [key, ...rest] = line.split("=");
							sqConfig[key.trim()] = rest.join("=").trim();
						}
					}

					sqScanEnabled = true;

					/** @TODO Should store this encrypted, in Keychain or use an input box */
					let sqProjectToken = getWorkspaceOrGlobalConfig("sonarqube.projectToken");
					if(sqProjectToken==null || sqProjectToken=="") {
						showNotification("SonarQube token not set","Please configure the project token in the extension to allow scanning.","Okay");
						sqScanEnabled = false;
					} else {
						sqConfig["projectToken"] = sqProjectToken;
					}
				}
			} else {
				sqScanEnabled = false;
				console.log(" [== SonarQube - no `.scannerwork` folder found. Don't do anything! ==]");
			}
		} else {
			sqScanEnabled = false;
			console.log(" [== SonarQube - Disabled with project setting. Don't do anything! ==]");
		}
	}

	provideIssues(editor) {
		if(sqScanEnabled==false) {
			return;
		}

		let issues = [];
		let sonarqube = this;

		// @NOTE We may need to adjust this. My project had it at the root, so this formula works out good:
		const url = sqConfig.serverUrl + "/api/issues/search?componentKeys=" + sqConfig.projectKey + "&files=" + nova.workspace.relativizePath(editor.document.path);
		// console.log("Checking with SonarQube about: [" + url + "]");

		// Setup the request, adding a header for authorization
		var request = new Request(url,
			{ headers: { "Authorization": "Bearer " + sqConfig.projectToken, }}
		);

		// A promise on the fetch to deliver the issues (or show error connecting)
		var promise = new Promise(function(resolve, reject) {
			fetch(request).then(function(response) {
				if(response.ok) {
					response.text().then(function(text) {
						sonarqube.deliverIssues(issues, text);
						resolve(issues);
					});
				} else {
					// SonarQube may fail if the token is no good. Warn the user if this happens:
					let message = "Check your settings";
					if(response.status==401) {
						message = "Not authorized! Make sure you have a valid token!";
						// Make this false to stop scanning!
						sqScanEnabled = false;
						showNotification("SonarQube token may not be valid","Your token may not be valid, please check and update to all scanning.","Okay");
					}
					nova.workspace.showErrorMessage("Reponse status " + response.status + ": " + message );
					reject();
				}
			});
		});

		return promise;
	}

	/**
	 * Converts the JSON from SonarQube and makes them into issues for Nova
	 * @param {Array} issues - The Array of issues
	 * @param {String} text - The text of JSON from SonarQube
	 */
	deliverIssues(issues, text) {
		let report = JSON.parse(text);

		report.issues.forEach((iss) => {
			let issue = new Issue();
			issue.source = "SonarQube";
			issue.code = iss.rule;
			issue.message = iss.type + ": " + iss.message;
			issue.severity = IssueSeverity.Hint;
			if(iss.textRange) {
				issue.line = iss.textRange.startLine;
				issue.column = iss.textRange.startColumn;
				issue.endLine = iss.textRange.endLine;
				issue.endColumn = iss.textRange.endColumn;
			}
			issues.push(issue);
		});

		return issues;
	}
}

var sonarqube = nova.assistants.registerIssueAssistant("*", new SonarQubeIssuesProvider());

module.exports = SonarQubeIssuesProvider;
