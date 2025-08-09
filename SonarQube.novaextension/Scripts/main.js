const { showNotification, getStringOfFile, consoleLogObject, isWorkspace, getWorkspaceOrGlobalConfig } = require("./nova-utils.js");

// Set this up as a variable. If we initialize at the bottom, then activate doesn't run, which is
// where we will setup our commands!
var sonarqube;

var sqConfig = {};
var sqScanEnabled = false;

// States
var sqScannerWorkSet = false;
var sqTokenSet = false;
var sqActive = false;

exports.activate = function() {
	if(nova.inDevMode()) {
		console.log(" [== SonarQube Extension Activated ==]");
	}
	sonarqube = nova.assistants.registerIssueAssistant("*", new SonarQubeIssuesProvider());

	// ---- Menu function ----
	nova.commands.register("sonarqube.restart", () => { return restartSonarQube(); });

	nova.commands.register("sonarqube.token.set", () => { return setProjectToken(); });

	nova.commands.register("sonarqube.token.clear", () => { return clearProjectToken(); });

	nova.commands.register("sonarqube.active.toggle", () => { return toggleActive(); });

	nova.commands.register("sonarqube.open.dashboard", () => { return openDashboardURL(); });

	nova.commands.register("sonarqube.open.server", () => { return openServerURL(); });
}

exports.deactivate = function() {
	// Clean up state before the extension is deactivated
	if(nova.inDevMode()) {
		console.log(" [== SonarQube Extension Deactivated ==]");
	}
}

exports.doSonarQubeScan = function() {
	if(nova.inDevMode()) {
		console.log("doSonarQubeScan()...")
	}
	// var sqSonarScanner = "~/Downloads/sonar-scanner-7.0.2.4839-macosx-aarch64/bin/sonar-scanner";
	// const process = new Process(sqSonarScanner, {
	// 	args: [ '-Dsonar.projectKey="' + sqProjectKeymyproject + '"' ],
	// 	cwd: nova.workspace.path
	// });
	// process.start();
}

function openDashboardURL() { nova.openURL(sqConfig["dashboardUrl"] ); }

function openServerURL() { nova.openURL(sqConfig["serverUrl"] ); }

/**
 * Changes the project's enable setting
 */
function toggleActive() {
	return new Promise((resolve) => {
		var enabled = getWorkspaceOrGlobalConfig("sonarqube.enabled") ?? false;
		showNotification("SonarQube issues","SonarQube issues have been " + ((enabled) ? "dis" : "en") + "abled!","Okay");
		nova.workspace.config.set("sonarqube.enabled", !enabled);
		nova.workspace.context.set("sqActive", !enabled);
		// if(nova.inDevMode()) {
		// 	console.log("SQACTIVE = " + nova.workspace.context.get("sqActive"));
		// }
	});
}

/**
 * Tries to set the project's token in Keychain so that we can scan
 */
function setProjectToken() {
	return new Promise((resolve) => {
		var taskId = sqConfig["ceTaskId"] ?? "";
		if(taskId=="") {
			nova.workspace.showActionPanel("We do not have a ceTaskId in the report-task.txt so we can't configure your token");
		 	resolve(false);
		} else {
			nova.workspace.showInputPanel(
				"Enter your token for the project \"" + sqConfig["projectKey"] + "\"",
				{ label: "Token", prompt: "Store", secure: true },
				(result) => {
					if(result===undefined) {
						resolve(false);
					} else {
						setValueOfProjectToken(taskId, result);
						restartSonarQube();
						resolve(true);

					}
				}
			);
		}
	});
}

/**
 * Used to remove the project token from Keychain
 */
function clearProjectToken() {
	return new Promise((resolve) => {
		var taskId = sqConfig["ceTaskId"] ?? "";
		if(taskId=="") {
			nova.workspace.showActionPanel("Cannot clear token. No ceTaskId set in report-task.txt");
			resolve(false);
		} else {
			var oldToken = getValueOfProjectToken(taskId);
			if(oldToken=="" || oldToken==null)  {
				nova.workspace.showActionPanel("No token is set for this project");
				resolve(false);
			} else {
				// We should probably get them to confirm that they want to remove the token!
				nova.workspace.showActionPanel("Are you sure you want to clear the token for this task?", { buttons: [ "No", "Yes" ]}, (result) => {
					if(result==1) {
						clearValueOfProjectToken(taskId);
						// Only set token to false, project may still be active scanned once new token is entered!
						sqTokenSet = false;
						nova.workspace.context.set("sqTokenSet", sqTokenSet);
						restartSonarQube();
						resolve(true);
					}
					resolve(false);
				});
			}
		}
	});
}

/**
 * Utility function that gets the value of the token from Keychain
 * @param {string} taskId - The ceTaskId that the SonarQube project is using
 */
function getValueOfProjectToken(taskId) { return nova.credentials.getPassword("token-"+taskId, "sonarqube"); }

/**
 * Utility function that sets the value of the token from Keychain
 * @param {string} taskId - The ceTaskId that the SonarQube project is using
 * @param {string} value - The value of the token for this user
 */
function setValueOfProjectToken(taskId, value) { nova.credentials.setPassword("token-"+taskId, "sonarqube", value); }

/**
 * Utility function that removed the token from Keychain
 * @param {string} taskId - The ceTaskId that the SonarQube project is using
 */
function clearValueOfProjectToken(taskId) { nova.credentials.removePassword("token-"+taskId, "sonarqube"); }

/**
 * Used to restart the extension
 */
function restartSonarQube() {
	sonarqube.dispose();
	sonarqube = nova.assistants.registerIssueAssistant("*", new SonarQubeIssuesProvider());
}

class SonarQubeIssuesProvider {
	constructor() {
		if(nova.inDevMode()) {
			console.log(" [== SonarQube Constructor ==]");
		}

		sqScannerWorkSet = false;

		// ---- Setup to watch configs for changes and restart if needed ----
		nova.workspace.config.onDidChange("sonarqube.enabled", function() { restartSonarQube(); });

		nova.workspace.config.onDidChange("sonarqube.projectToken", function() { restartSonarQube(); });

		// Check if scan is enabled for this project, and if so, do it!
		var enabled = getWorkspaceOrGlobalConfig("sonarqube.enabled");
		nova.workspace.context.set("sqActive", enabled);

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

					sqScannerWorkSet = true;

					sqScanEnabled = true;
					sqTokenSet = false;
					nova.workspace.context.set("sqTokenSet", sqTokenSet);

					let sqProjectToken = getValueOfProjectToken(sqConfig["ceTaskId"]);
					if(sqProjectToken==null || sqProjectToken=="") {
						let request = new NotificationRequest("sonarqube-nova-message");
						request.title = nova.localize("SonarQube token not set");
						request.body = nova.localize("The token is not set for this project. To see SonarQube issues, please set this token.");
						request.actions = [ "Later", "Set token" ];
						let promise = nova.notifications.add(request);
						promise.then((reply) => {
							if(reply.actionIdx==1) {
								setProjectToken();
							}
						});

						sqScanEnabled = false;
					} else {
						sqTokenSet = true;
						nova.workspace.context.set("sqTokenSet", sqTokenSet);
						sqConfig["projectToken"] = sqProjectToken;
					}
				}
			} else {
				sqScanEnabled = false;
				if(nova.inDevMode()) {
					console.log(" [== SonarQube - no `.scannerwork` folder found. Don't do anything! ==]");
				}
			}
		} else {
			sqScanEnabled = false;
			if(nova.inDevMode()) {
				console.log(" [== SonarQube - Disabled with project setting. Don't do anything! ==]");
			}
		}

		// If we got a scannerwork folder, let's set a context that the menu can use to show the dashboard
		nova.workspace.context.set("sqScannerWorkSet", sqScannerWorkSet);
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
			}).catch(function(error) {
				if(nova.inDevMode()) {
					console.error("Fetch Error - ",error);
				}
				// To prevent this from popping up over and over again, check if scan is active
				if(sqScanEnabled) {
					var message = error + "\n\nCheck the server and your configuration, then try restarting SonarQube extension.";
					showNotification("SonarQube error",message,"Okay");
					nova.workspace.showErrorMessage(message);
					sqScanEnabled = false;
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
